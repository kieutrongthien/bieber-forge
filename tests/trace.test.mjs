// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ownSkill, usage, usageOf } from "../evals/trace.mjs";

const plugin = path.resolve("/tmp/contender");
const event = (...parts) => JSON.stringify({ type: "assistant", message: { content: parts } });
const call = (name, input) => ({ type: "tool_use", name, input });

test("trace: the skills, the plugin's own files and the shell commands of a run", () => {
  const text = [
    JSON.stringify({ type: "system", subtype: "init", skills: ["work", "debug"] }),
    event({ type: "text", text: "Looking." }, call("Skill", { skill: "bieber-forge:work", args: "fix" })),
    event(call("Read", { file_path: path.join(plugin, "skills/work/references/debug.md") }), call("Read", { file_path: "/tmp/project/src/parse.js" })),
    event(call("Read", { file_path: path.join(plugin, "skills/work/references/debug.md") }), call("Bash", { command: "npm test" }), call("Bash", { command: "git diff" })),
    "not json",
    JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } }),
  ].join("\n");
  assert.deepEqual(usage(text, plugin), { skills: ["bieber-forge:work"], reads: ["skills/work/references/debug.md"], shell: 2 });
});

test("trace: a run without tool calls used nothing, and a missing trace is unknown", () => {
  assert.deepEqual(usage(event({ type: "text", text: "Done." }), plugin), { skills: [], reads: [], shell: 0 });
  assert.equal(usageOf(path.join(plugin, "no-such-trace.jsonl"), plugin), null);
});

test("trace: a skill counts as the plugin's own by its prefix or by its name", () => {
  assert.ok(ownSkill(["bieber-forge:work"], "bieber-forge", ["work"]));
  assert.ok(ownSkill(["work"], "bieber-forge", ["work"]));
  assert.ok(ownSkill(["superpowers:systematic-debugging"], "superpowers", []));
  assert.ok(!ownSkill(["debug", "simplify"], "bieber-forge", ["work", "init"]));
  assert.ok(!ownSkill([], "none", []));
});

test("trace: a plugin loaded through another name of its folder still counts", (t) => {
  // Windows gives the temp folder a short name, macOS a link. The trace has the real path.
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "forge-trace-")));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const real = path.join(base, "real");
  const link = path.join(base, "link");
  const file = "skills/work/SKILL.md";
  fs.mkdirSync(path.join(real, "skills/work"), { recursive: true });
  fs.writeFileSync(path.join(real, file), "x");
  fs.symlinkSync(real, link, "junction");
  assert.deepEqual(usage(event(call("Read", { file_path: path.join(real, file) })), link).reads, [file]);
  assert.deepEqual(usage(event(call("Read", { file_path: path.join(link, file) })), real).reads, [file]);
});
