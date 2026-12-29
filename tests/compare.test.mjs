// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { casesOf, discard, overlayPlugin, summarize } from "../evals/compare.mjs";
import { temp } from "./helpers.mjs";

const run = (name, score, error = null) => ({ case: name, score, usd: 0.1, error, checks: {} });

test("benchmark: a run that ended in an error is left out, and totals use only shared cases", () => {
  const { columns, common } = summarize([
    { name: "a", model: "m", runs: [run("x", 1), run("x", 0, "out of usage credits"), run("y", 0)] },
    { name: "b", model: "m", runs: [run("x", 0.5), run("y", 0, "limit")] },
  ]);
  assert.deepEqual(common, ["x"]);
  assert.deepEqual(columns.map((c) => [c.name, c.score, c.failed]), [["a", 1, 1], ["b", 0.5, 1]]);
});

test("benchmark: two results of one plugin and model are one column, another model is not", () => {
  const { columns } = summarize([{ name: "a", model: "m", runs: [run("x", 1)] }, { name: "a", model: "m", runs: [run("x", 0)] }, { name: "a", model: "n", runs: [run("x", 1)] }]);
  assert.deepEqual(columns.map((c) => c.score), [0.5, 1]);
});

test("benchmark: a run folder with a locked part does not stop the run", { skip: process.platform === "win32" || process.getuid?.() === 0 }, () => {
  const dir = temp("run");
  const locked = path.join(dir, "sealed");
  fs.mkdirSync(path.join(locked, "inner"), { recursive: true });
  fs.chmodSync(locked, 0o000);
  assert.equal(discard(dir), false);
  fs.chmodSync(locked, 0o700);
  assert.equal(discard(dir), true);
});

test("benchmark: an overlay wins over the folder under it, and no cases are copied along", () => {
  const under = temp("under"), over = temp("over"), target = temp("target");
  const put = (dir, file, content) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), content); };
  put(under, "only.md", "under");
  put(under, "both.md", "under");
  put(under, "evals/case/prompt.md", "under");
  put(under, "evals-holdout/case/prompt.md", "under");
  put(under, "evals-factory/case/prompt.md", "under");
  put(over, "both.md", "over");
  put(over, "hooks/hooks.json", "over");
  overlayPlugin(target, `${under}+${over}`);
  assert.deepEqual(["only.md", "both.md", "hooks/hooks.json"].map((f) => fs.readFileSync(path.join(target, f), "utf8")), ["under", "over", "over"]);
  assert.equal(fs.existsSync(path.join(target, "evals")) || fs.existsSync(path.join(target, "evals-holdout")) || fs.existsSync(path.join(target, "evals-factory")), false);
});

test("benchmark: the holdout cases are a set of their own, outside what the command finds by default", () => {
  const dev = casesOf("dev"), holdout = casesOf("holdout");
  assert.ok(dev.cases.includes("small-edit"));
  assert.ok(holdout.cases.length >= 6);
  assert.equal(holdout.cases.some((c) => dev.cases.includes(c)), false);
  assert.equal(path.relative(dev.dir, holdout.dir).startsWith(".."), true);
  for (const c of holdout.cases) {
    assert.ok(fs.existsSync(path.join(holdout.dir, c, "prompt.md")), c);
    assert.ok(fs.readdirSync(path.join(holdout.dir, c, "graders")).length >= 2, c);
  }
  assert.throws(() => casesOf("other"), /no set other/);
});

test("benchmark: the factory cases are a set of their own with valid fixtures, prompts, and graders", () => {
  const dev = casesOf("dev"), factory = casesOf("factory");
  assert.ok(factory.cases.length >= 5, `expected >= 5 factory cases, got ${factory.cases.length}`);
  assert.equal(factory.cases.some((c) => dev.cases.includes(c)), false);
  for (const c of factory.cases) {
    assert.ok(fs.existsSync(path.join(factory.dir, c, "case.yaml")), `${c}/case.yaml`);
    assert.ok(fs.existsSync(path.join(factory.dir, c, "fixture.sh")), `${c}/fixture.sh`);
    assert.ok(fs.existsSync(path.join(factory.dir, c, "prompt.md")), `${c}/prompt.md`);
    assert.ok(fs.readdirSync(path.join(factory.dir, c, "graders")).filter((g) => g.endsWith(".md")).length >= 3, `${c}/graders`);
  }

  const hard = casesOf("factory-hard");
  assert.ok(hard.cases.length >= 3, `expected >= 3 factory-hard cases, got ${hard.cases.length}`);
  for (const c of hard.cases) {
    assert.ok(fs.existsSync(path.join(hard.dir, c, "case.yaml")), `${c}/case.yaml`);
    assert.ok(fs.existsSync(path.join(hard.dir, c, "fixture.sh")), `${c}/fixture.sh`);
    assert.ok(fs.existsSync(path.join(hard.dir, c, "prompt.md")), `${c}/prompt.md`);
    assert.ok(fs.readdirSync(path.join(hard.dir, c, "graders")).filter((g) => g.endsWith(".md")).length >= 3, `${c}/graders`);
  }
});
