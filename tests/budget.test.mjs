// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// What the plugin costs in context. Tokens are estimated as one for each four bytes of English text.
// The limits stand in docs/design.md. Raise one only with an eval that shows what the extra text buys.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ROOT } from "./helpers.mjs";

const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const tokens = (text) => Math.ceil(Buffer.byteLength(text) / 4);
const field = (text, name) => text.match(/^---\n([\s\S]*?)\n---/)[1].match(new RegExp(`^${name}:\\s*(.+)$`, "m"))?.[1] ?? "";
const skills = fs.readdirSync(path.join(ROOT, "skills")).map((name) => ({ name, text: read(`skills/${name}/SKILL.md`) }));
const references = fs.readdirSync(path.join(ROOT, "skills/work/references")).map((f) => ({ f, size: tokens(read(`skills/work/references/${f}`)) }));
const work = tokens(read("skills/work/SKILL.md"));

test("budget: every session pays at most 300 tokens, and only the work skill starts by itself", () => {
  const auto = skills.filter((s) => field(s.text, "disable-model-invocation") !== "true");
  assert.deepEqual(auto.map((s) => s.name), ["work"]);
  const agents = fs.readdirSync(path.join(ROOT, "agents")).map((f) => read(`agents/${f}`));
  const always = [...auto.map((s) => s.text), ...agents].map((t) => `bieber-forge:${field(t, "name")} ${field(t, "description")}`).join("\n");
  assert.ok(tokens(always) <= 300, `${tokens(always)} tokens`);
  assert.ok(!fs.existsSync(path.join(ROOT, "hooks")), "a hook of the plugin itself would run in every project");
});

test("budget: medium work reads at most 1,500 tokens, large work at most 6,000", () => {
  const largest = Math.max(...references.filter((r) => r.f !== "contract.md").map((r) => r.size));
  assert.ok(work + largest <= 1500, `${work + largest} tokens with one reference`);
  const all = work + references.reduce((sum, r) => sum + r.size, 0);
  assert.ok(all <= 6000, `${all} tokens with every reference`);
});

test("every file a skill links to exists, and every reference is linked", () => {
  for (const { name, text } of skills) {
    const dir = path.join(ROOT, "skills", name);
    const links = [...text.matchAll(/\]\((?!https?:|#)([^)#]+)/g)].map((m) => m[1]);
    for (const l of links) assert.ok(fs.existsSync(path.join(dir, l)), `${name}: ${l}`);
    for (const r of fs.existsSync(path.join(dir, "references")) ? fs.readdirSync(path.join(dir, "references")) : []) assert.ok(links.includes(`references/${r}`), `${name}: ${r} is never read`);
  }
});

test("the plugin depends on no other plugin", () => {
  assert.equal(JSON.parse(read(".claude-plugin/plugin.json")).dependencies, undefined);
  for (const { name, text } of skills) assert.doesNotMatch(text, /superpowers|ponytail|caveman|context7|claude plugin install/i, name);
});
