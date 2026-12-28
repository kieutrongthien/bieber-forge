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
const field = (text, name) => text.match(/^---\r?\n([\s\S]*?)\r?\n---/)[1].match(new RegExp(`^${name}:\\s*(.+)$`, "m"))?.[1] ?? "";
const skills = fs.readdirSync(path.join(ROOT, "skills")).map((name) => ({ name, text: read(`skills/${name}/SKILL.md`) }));
const references = fs.readdirSync(path.join(ROOT, "skills/work/references")).map((f) => ({ f, size: tokens(read(`skills/work/references/${f}`)) }));
const work = tokens(read("skills/work/SKILL.md"));

const auto = skills.filter((s) => field(s.text, "disable-model-invocation") !== "true");
const agents = fs.readdirSync(path.join(ROOT, "agents")).map((f) => read(`agents/${f}`));
const always = tokens([...auto.map((s) => s.text), ...agents].map((t) => `bieber-forge:${field(t, "name")} ${field(t, "description")}`).join("\n"));
const rules = tokens(read("hooks/rules.md"));
const session = always + rules;
const medium = work + Math.max(...references.filter((r) => r.f !== "contract.md").map((r) => r.size));
const large = work + references.reduce((sum, r) => sum + r.size, 0);

test("budget: every session pays at most 600 tokens, and only the work skill starts by itself", () => {
  assert.deepEqual(auto.map((s) => s.name), ["work"]);
  assert.ok(session <= 600, `${session} tokens, ${rules} of them rules`);
});

test("budget: medium work reads at most 1,500 tokens, large work at most 6,000", () => {
  assert.ok(medium <= 1500, `${medium} tokens with one reference`);
  assert.ok(large <= 6000, `${large} tokens with every reference`);
});

test("budget: the Now column of docs/design.md shows today's sizes", () => {
  const now = (row) => read("docs/design.md").match(new RegExp(`^\\| ${row}[^\\n]*\\| ([^|]+) \\|$`, "m"))?.[1];
  const shown = { session: now("Every session"), medium: now("Medium work"), large: now("Large work") };
  const wanted = Object.fromEntries(Object.entries({ session, medium, large }).map(([k, n]) => [k, n.toLocaleString("en-US")]));
  assert.deepEqual(shown, wanted, "copy these numbers into the token budget table of docs/design.md");
});

test("every file a skill links to exists, and every reference is linked", () => {
  for (const { name, text } of skills) {
    const dir = path.join(ROOT, "skills", name);
    const links = [...text.matchAll(/\]\((?!https?:|#)([^)#]+)/g)].map((m) => m[1]);
    for (const l of links) assert.ok(fs.existsSync(path.join(dir, l)), `${name}: ${l}`);
    for (const r of fs.existsSync(path.join(dir, "references")) ? fs.readdirSync(path.join(dir, "references")) : []) assert.ok(links.includes(`references/${r}`), `${name}: ${r} is never read`);
  }
});

test("the plugin depends on no other plugin, and references never use CLAUDE_PLUGIN_ROOT", () => {
  assert.equal(JSON.parse(read(".claude-plugin/plugin.json")).dependencies, undefined);
  const forbidden = /superpowers|ponytail|caveman|context7|claude plugin install/i;
  for (const { name, text } of skills) {
    assert.doesNotMatch(text, forbidden, name);
    const refDir = path.join(ROOT, "skills", name, "references");
    for (const r of fs.existsSync(refDir) ? fs.readdirSync(refDir) : []) {
      const body = read(`skills/${name}/references/${r}`);
      assert.doesNotMatch(body, forbidden, `${name}/${r}`);
      assert.doesNotMatch(body, /\$\{CLAUDE_PLUGIN_ROOT\}/, `${name}/${r} must write <plugin> instead`);
    }
  }
  for (const text of agents) assert.doesNotMatch(text, forbidden, "agent");
});
