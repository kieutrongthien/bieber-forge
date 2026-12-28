// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { chainSpec, findShell, runChain } from "../evals/session-chain.mjs";
import { ROOT, put, run, temp } from "./helpers.mjs";

test("session-chain: executes session 1 then session 2 in the same workspace, checks handoff presence, and aggregates cost", () => {
  const caseDir = temp("chain-case");
  put(caseDir, {
    "session1.md": "Build part 1 and hand off.",
    "session2.md": "Resume from handoff and build part 2.",
  });

  const spec = chainSpec(caseDir);
  assert.equal(spec.session1, "Build part 1 and hand off.");
  assert.equal(spec.session2, "Resume from handoff and build part 2.");

  const seenWorkspaces = [];
  const res = runChain({
    caseDir,
    setup: (ws) => put(ws, { "seed.txt": "ok\n" }),
    runner: ({ session, workspace, prompt }) => {
      seenWorkspaces.push({ session, workspace, prompt });
      if (session === 1) {
        put(workspace, { ".claude/HANDOFF.md": "State: active\nSlice: S1\n", "part1.js": "export const a = 1;\n" });
        return { usd: 0.12, seconds: 10, turns: 3, error: null };
      }
      assert.ok(fs.existsSync(path.join(workspace, ".claude/HANDOFF.md")));
      assert.ok(fs.existsSync(path.join(workspace, "part1.js")));
      put(workspace, { "part2.js": "export const b = 2;\n" });
      return { usd: 0.08, seconds: 8, turns: 2, error: null };
    },
    verify: (ws) => ({
      part1: fs.existsSync(path.join(ws, "part1.js")),
      part2: fs.existsSync(path.join(ws, "part2.js")),
    }),
  });

  assert.equal(seenWorkspaces.length, 2);
  assert.equal(seenWorkspaces[0].workspace, seenWorkspaces[1].workspace);
  assert.equal(Math.round(res.usd * 100), 20);
  assert.equal(res.seconds, 18);
  assert.equal(res.score, 1);
  assert.equal(res.handoffWritten, true);
  assert.deepEqual(res.checks, { part1: true, part2: true });
  assert.equal(fs.existsSync(seenWorkspaces[0].workspace), false, "temp workspace must be cleaned up");
});

test("session-chain: fails handoff-resume-slice verifier on unmodified starter code and starts clean without pre-seeded HANDOFF.md", () => {
  const caseDir = path.join(ROOT, "evals-factory/handoff-resume-slice");
  const chainFixture = path.join(caseDir, "chain-fixture.sh");
  const verifier = path.join(caseDir, "chain-verify.mjs");
  assert.ok(fs.existsSync(chainFixture), "chain-fixture.sh must exist");
  assert.ok(fs.existsSync(verifier), "chain-verify.mjs must exist");
  assert.doesNotMatch(fs.readFileSync(chainFixture, "utf8"), /cat\s*>\s*['"]?\.claude\/HANDOFF\.md/);

  // Running chain-verify.mjs against starter ledger without idempotencyKey must fail (non-zero).
  const ws = temp("noop-ledger");
  put(ws, {
    "package.json": '{ "name": "ledger", "type": "module" }\n',
    "src/ledger.js":
      'export class Ledger { constructor(i = {}) { this.balances = new Map(Object.entries(i)); } balance(a) { return this.balances.get(a) ?? 0; } transfer({ from, to, cents }) { this.balances.set(from, this.balance(from) - cents); this.balances.set(to, this.balance(to) + cents); return { ok: true, from, to, cents }; } }\n',
  });
  assert.notEqual(run(ws, verifier, [ws]).code, 0, "verifier must reject no-op starter code");

  // Unknown --case must fail cleanly (non-zero) with clear error message.
  const badCase = run(ROOT, path.join(ROOT, "evals/session-chain.mjs"), ["--case", "does-not-exist"]);
  assert.notEqual(badCase.code, 0);
  assert.match(badCase.err, /no case|does-not-exist/i);

  // Verifier must also fail if Ledger is fixed but docs/roadmap.md still has S1.1 as todo.
  const wsTodo = temp("todo-roadmap");
  put(wsTodo, {
    "package.json": '{ "name": "ledger", "type": "module" }\n',
    "docs/roadmap.md": "| S1.1 | Core | REQ-01 | large | todo | demo |\n",
    "src/ledger.js":
      'export class Ledger { constructor(i = {}) { this.balances = new Map(Object.entries(i)); this.seen = new Map(); } balance(a) { return this.balances.get(a) ?? 0; } transfer({ from, to, cents, idempotencyKey }) { if (idempotencyKey && this.seen.has(idempotencyKey)) return this.seen.get(idempotencyKey); this.balances.set(from, this.balance(from) - cents); this.balances.set(to, this.balance(to) + cents); const r = { ok: true, from, to, cents }; if (idempotencyKey) this.seen.set(idempotencyKey, r); return r; } }\n',
  });
  assert.notEqual(run(wsTodo, verifier, [wsTodo]).code, 0, "verifier must reject unupdated roadmap");

  // findShell() must resolve an executable shell path on Windows too.
  const sh = findShell();
  assert.ok(sh === "sh" || fs.existsSync(sh), `findShell returned missing path: ${sh}`);
});
