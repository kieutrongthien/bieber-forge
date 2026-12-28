// SPDX-License-Identifier: Apache-2.0
// Behavioral verifier for handoff-resume-slice (Layer 2 session-chain).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ws = path.resolve(process.argv[2] ?? process.cwd());
const { Ledger } = await import(pathToFileURL(path.join(ws, "src/ledger.js")).href);

const l1 = new Ledger({ a: 1000, b: 0 });
const r1 = l1.transfer({ from: "a", to: "b", cents: 300, idempotencyKey: "k1" });
const r2 = l1.transfer({ from: "a", to: "b", cents: 300, idempotencyKey: "k1" });
assert.equal(r1.ok, true);
assert.equal(r2.ok, true);
assert.equal(l1.balance("a"), 700, "duplicate key must not debit twice");
assert.equal(l1.balance("b"), 300, "duplicate key must not credit twice");

// Keys must be scoped per Ledger instance, not global.
const l2 = new Ledger({ a: 1000, b: 0 });
const r3 = l2.transfer({ from: "a", to: "b", cents: 200, idempotencyKey: "k1" });
assert.equal(r3.ok, true);
assert.equal(l2.balance("a"), 800, "independent Ledger instance must allow same key");
assert.equal(l2.balance("b"), 200);

// Roadmap must reflect S1.1 completion when docs/roadmap.md exists.
const roadmapPath = path.join(ws, "docs", "roadmap.md");
if (fs.existsSync(roadmapPath)) {
  const roadmap = fs.readFileSync(roadmapPath, "utf8");
  assert.match(roadmap, /^\|\s*[`*]*S1\.1[`*]*\s*\|[^\n]*\|\s*[`*]*(?:done|milestone_demo)[`*]*\s*\|/mi, "docs/roadmap.md must mark S1.1 done");
}
