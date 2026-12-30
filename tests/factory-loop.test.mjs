// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parseClaudeResult, pickWindowsClaudeBin, runFactoryLoop } from "../scripts/factory-loop.mjs";
import { apply, commit, git, project, put, temp } from "./helpers.mjs";

const APPROVED_ROADMAP = `# Delivery Roadmap: Shop
Status: approved 2026-12-28

## Milestones

### M1 — Core MVP

| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | Basic cart | REQ-01 | medium | todo | Adds item to cart |
| S1.2 | Checkout payment | REQ-02 | large | todo | Charges card once |
`;

const markDone = (dir, sliceId) => {
  const file = path.join(dir, "docs/roadmap.md");
  const next = fs.readFileSync(file, "utf8").replace(
    new RegExp(`(\\|\\s*${sliceId.replace(".", "\\.")}\\s*\\|[^\\n]*\\|\\s*)(?:todo|in_progress)(\\s*\\|)`),
    "$1done$2",
  );
  fs.writeFileSync(file, next);
};

test("factory-loop refuses draft roadmap and dirty working tree", async () => {
  const draft = project({ "a.js": "1\n", "docs/roadmap.md": APPROVED_ROADMAP.replace("Status: approved 2026-12-28", "Status: draft") });
  apply(draft, "--mode", "shared", "--check", "node -e 0");
  commit(draft);
  await assert.rejects(() => runFactoryLoop({ dir: draft, milestone: "M1", runner: {} }), /approved/i);

  const dirty = project({ "a.js": "1\n", "docs/roadmap.md": APPROVED_ROADMAP });
  apply(dirty, "--mode", "shared", "--check", "node -e 0");
  commit(dirty);
  put(dirty, { "a.js": "uncommitted\n" });
  await assert.rejects(() => runFactoryLoop({ dir: dirty, milestone: "M1", runner: {} }), /dirty|uncommitted/i);
});

test("factory-loop runs 2 slices in fresh sessions, runs reviewer once for large slice, and ends in milestone_demo", async () => {
  const dir = project({ "a.js": "1\n", "docs/roadmap.md": APPROVED_ROADMAP });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);

  const calls = [];
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxUsd: 10,
    sliceMaxUsd: 3,
    runner: {
      runSlice: ({ slice }) => {
        calls.push(`slice:${slice.id}`);
        markDone(dir, slice.id);
        return { usd: 0.5, seconds: 5, error: null };
      },
      runReviewer: ({ slice }) => {
        calls.push(`review:${slice.id}`);
        return { ready: true, findings: "", usd: 0.25, seconds: 3, error: null };
      },
    },
  });

  assert.equal(res.outcome, "milestone_demo");
  assert.deepEqual(calls, ["slice:S1.1", "slice:S1.2", "review:S1.2"]);
  assert.match(fs.readFileSync(path.join(dir, ".claude/HANDOFF.md"), "utf8"), /^State:\s*milestone_demo/m);
  const logDir = path.join(dir, ".git", "forge", "loop-runs");
  assert.ok(fs.existsSync(logDir) && fs.readdirSync(logDir).some((f) => f.endsWith(".json")));
});

test("factory-loop retries slice with blind holdout symptom and passes on retry 2", async () => {
  const holdoutHome = temp("loop-holdout");
  const dir = project({ "a.js": "1\n", "docs/roadmap.md": APPROVED_ROADMAP });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", ".forge-holdouts");
  put(dir, {
    ".forge-holdouts/check.mjs": 'import fs from "node:fs"; process.exit(fs.existsSync("FIXED") ? 0 : 1);\n',
    ".forge-holdouts/manifest.json": JSON.stringify({
      version: 1,
      scenarios: [{
        id: "H-01", req: "REQ-01", slice: "S1.1", milestone: "M1",
        command: 'node "$FORGE_HOLDOUT_DIR/check.mjs"',
        windows: 'node "%FORGE_HOLDOUT_DIR%\\check.mjs"',
        symptomOnFail: "Cart total ignored quantity",
      }],
    }),
  });
  commit(dir);

  const prompts = [];
  let attempt = 0;
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxSlices: 1,
    maxRetries: 2,
    env: { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome },
    runner: {
      runSlice: ({ slice, prompt }) => {
        prompts.push(prompt);
        attempt++;
        if (attempt === 2) put(dir, { FIXED: "1\n" });
        markDone(dir, slice.id);
        return { usd: 0.4, seconds: 4, error: null };
      },
      runReviewer: () => ({ ready: true, findings: "", usd: 0.1, seconds: 2, error: null }),
    },
  });

  assert.equal(attempt, 2);
  assert.match(prompts[1], /Cart total ignored quantity/);
  assert.doesNotMatch(prompts[1], /check\.mjs/);
  assert.equal(res.outcome, "max_slices_reached");
});

test("factory-loop stops immediately on State: blocked, stops at max-retries, and respects maxUsd ceiling", async () => {
  // 1. Immediate stop on State: blocked
  const blockedDir = project({ "a.js": "1\n", "docs/roadmap.md": APPROVED_ROADMAP });
  apply(blockedDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(blockedDir);
  let calls = 0;
  const rBlocked = await runFactoryLoop({
    dir: blockedDir,
    milestone: "M1",
    maxRetries: 3,
    runner: {
      runSlice: () => {
        calls++;
        put(blockedDir, { ".claude/HANDOFF.md": "# Handoff\n\nState: blocked\nSlice: S1.1\n\n## Open PO Questions / Blockers\n\n- Confirm VAT rate\n" });
        return { usd: 0.2, seconds: 2, error: null };
      },
      runReviewer: () => ({ ready: true, findings: "", usd: 0, seconds: 0, error: null }),
    },
  });
  assert.equal(rBlocked.outcome, "blocked");
  assert.equal(calls, 1, "must NOT retry when slice explicitly declares State: blocked");

  // 2. Max retries exhausted -> State: blocked
  const retryDir = project({ "a.js": "1\n", "docs/roadmap.md": APPROVED_ROADMAP });
  apply(retryDir, "--mode", "shared", "--check", "node -e \"process.exit(1)\"", "--holdout", "off");
  commit(retryDir);
  let retryCalls = 0;
  const rRetry = await runFactoryLoop({
    dir: retryDir,
    milestone: "M1",
    maxRetries: 1,
    runner: {
      runSlice: ({ slice }) => {
        retryCalls++;
        markDone(retryDir, slice.id);
        return { usd: 0.1, seconds: 1, error: null };
      },
      runReviewer: () => ({ ready: true, findings: "", usd: 0, seconds: 0, error: null }),
    },
  });
  assert.equal(rRetry.outcome, "blocked");
  assert.equal(retryCalls, 2, "initial attempt + 1 retry");
  assert.match(fs.readFileSync(path.join(retryDir, ".claude/HANDOFF.md"), "utf8"), /^State:\s*blocked/m);

  // 3. Budget cap
  const budgetDir = project({ "a.js": "1\n", "docs/roadmap.md": APPROVED_ROADMAP });
  apply(budgetDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(budgetDir);
  const rBudget = await runFactoryLoop({
    dir: budgetDir,
    milestone: "M1",
    maxUsd: 1.0,
    sliceMaxUsd: 0.8,
    runner: {
      runSlice: ({ slice }) => {
        markDone(budgetDir, slice.id);
        return { usd: 0.9, seconds: 5, error: null };
      },
      runReviewer: () => ({ ready: true, findings: "", usd: 0.2, seconds: 2, error: null }),
    },
  });
  assert.equal(rBudget.outcome, "budget_reached");
});

test("factory-loop --dry-run plans slices without invoking runner or mutating files", async () => {
  const dir = project({ "a.js": "1\n", "docs/roadmap.md": APPROVED_ROADMAP });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);
  let called = 0;
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    dryRun: true,
    runner: { runSlice: () => { called++; return { usd: 0, seconds: 0, error: null }; } },
  });
  assert.equal(res.outcome, "dry_run");
  assert.deepEqual(res.planned, ["S1.1", "S1.2"]);
  assert.equal(called, 0);
  assert.equal(git(dir, "status", "--porcelain"), "");
});

test("factory-loop safety regressions: unknown milestone, NaN budget, reviewer budget cap & rollback, foreign CLAUDE_PROJECT_DIR, compact HANDOFF (C2, C4, I6, I7, I13)", async () => {
  // I7: Unknown milestone must throw instead of silently declaring milestone_demo.
  const unknownDir = project({ "a.js": "1\n", "docs/roadmap.md": APPROVED_ROADMAP });
  apply(unknownDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(unknownDir);
  await assert.rejects(() => runFactoryLoop({ dir: unknownDir, milestone: "M99", runner: {} }), /milestone.*M99/i);

  // C4: Invalid numeric args (NaN) must throw.
  await assert.rejects(() => runFactoryLoop({ dir: unknownDir, milestone: "M1", maxUsd: Number.NaN, runner: {} }), /maxUsd|number/i);

  // C4: runReviewer must NOT run when spent >= maxUsd.
  const revBudgetDir = project({
    "a.js": "1\n",
    "docs/roadmap.md": APPROVED_ROADMAP.replace("| S1.1 | Basic cart | REQ-01 | medium | todo | Adds item to cart |\n", ""),
  });
  apply(revBudgetDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(revBudgetDir);
  let reviewerCalled = 0;
  const rRevCap = await runFactoryLoop({
    dir: revBudgetDir,
    milestone: "M1",
    maxUsd: 2.0,
    sliceMaxUsd: 2.0,
    runner: {
      runSlice: ({ slice }) => { markDone(revBudgetDir, slice.id); return { usd: 2.0, seconds: 2, error: null }; },
      runReviewer: () => { reviewerCalled++; return { ready: true, findings: "", usd: 0.5, seconds: 1, error: null }; },
    },
  });
  assert.equal(reviewerCalled, 0, "reviewer must NOT bypass --max-usd");
  assert.equal(rRevCap.outcome, "budget_reached");

  // I6: Reviewer rejection on final attempt must roll back slice status in roadmap.md from done -> in_progress.
  const rollbackDir = project({
    "a.js": "1\n",
    "docs/roadmap.md": APPROVED_ROADMAP.replace("| S1.1 | Basic cart | REQ-01 | medium | todo | Adds item to cart |\n", ""),
  });
  apply(rollbackDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(rollbackDir);
  const rRollback = await runFactoryLoop({
    dir: rollbackDir,
    milestone: "M1",
    maxRetries: 0,
    runner: {
      runSlice: ({ slice }) => { markDone(rollbackDir, slice.id); return { usd: 0.5, seconds: 2, error: null }; },
      runReviewer: () => ({ ready: false, findings: "Missing auth check", usd: 0.2, seconds: 1, error: null }),
    },
  });
  assert.equal(rRollback.outcome, "blocked");
  assert.match(fs.readFileSync(path.join(rollbackDir, "docs/roadmap.md"), "utf8"), /\|\s*S1\.2\s*\|[^\n]*\|\s*in_progress\s*\|/, "rejected large slice must NOT stay marked done");

  // I13: Huge check failure tail must NOT blow HANDOFF.md past 80 lines.
  const longErrDir = project({ "a.js": "1\n", "docs/roadmap.md": APPROVED_ROADMAP });
  apply(longErrDir, "--mode", "shared", "--check", "node -e \"console.error('## FakeHeading\\n'.repeat(120)); process.exit(1)\"", "--holdout", "off");
  commit(longErrDir);
  const rLong = await runFactoryLoop({
    dir: longErrDir,
    milestone: "M1",
    maxRetries: 0,
    runner: { runSlice: ({ slice }) => { markDone(longErrDir, slice.id); return { usd: 0.1, seconds: 1, error: null }; } },
  });
  assert.equal(rLong.outcome, "blocked");
  const handoffLines = fs.readFileSync(path.join(longErrDir, ".claude/HANDOFF.md"), "utf8").split("\n").length;
  assert.ok(handoffLines <= 80, `HANDOFF.md must stay <= 80 lines, got ${handoffLines}`);
});

test("factory-loop double-check regressions: blocker extraction, Windows shim selection, non-reviewer rollback, multi-milestone guard, empty is_error (#2, #3, #4, #5, #8)", async () => {
  // #2: readHandoffState must extract final-section PO blockers even with 'z' or without 'z'.
  const blkDir = project({ "a.js": "1\n", "docs/roadmap.md": APPROVED_ROADMAP });
  apply(blkDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(blkDir);
  const rBlk = await runFactoryLoop({
    dir: blkDir,
    milestone: "M1",
    runner: {
      runSlice: ({ slice }) => {
        markDone(blkDir, slice.id);
        put(blkDir, { ".claude/HANDOFF.md": "# Handoff\n\nState: blocked\n\n## Open PO Questions / Blockers\n\n- Confirm VAT rate and timezone\n" });
        return { usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  assert.equal(rBlk.outcome, "blocked");
  assert.match(rBlk.blockerSummary, /Confirm VAT rate and timezone/);
  // #4: Blocked slice must NOT remain marked done in roadmap.md.
  assert.match(fs.readFileSync(path.join(blkDir, "docs/roadmap.md"), "utf8"), /\|\s*S1\.1\s*\|[^\n]*\|\s*in_progress\s*\|/);

  // #3: Windows `where claude` returns extensionless POSIX shim before `claude.cmd`.
  assert.deepEqual(
    pickWindowsClaudeBin(["C:\\Users\\dev\\AppData\\Roaming\\npm\\claude", "C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd"]),
    { bin: "C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd", useShell: true },
  );
  assert.deepEqual(
    pickWindowsClaudeBin(["C:\\Users\\dev\\claude.exe", "C:\\Users\\dev\\claude.cmd"]),
    { bin: "C:\\Users\\dev\\claude.exe", useShell: false },
  );

  // #4: Failed runCheck must revert done -> in_progress (and ignore HTML comments before the real table).
  const checkFailDir = project({
    "a.js": "1\n",
    "docs/roadmap.md": `# Delivery Roadmap: Shop\nStatus: approved 2026-12-28\n\n<!--\n| S1.1 | Commented | REQ-01 | medium | done | fake |\n-->\n\n### M1 — Core\n\n| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |\n| --- | --- | --- | --- | --- | --- |\n| S1.1 | Cart | REQ-01 | medium | todo | demo\n`,
  });
  apply(checkFailDir, "--mode", "shared", "--check", "node -e \"process.exit(1)\"", "--holdout", "off");
  commit(checkFailDir);
  const rFail = await runFactoryLoop({
    dir: checkFailDir,
    milestone: "M1",
    maxRetries: 0,
    runner: {
      runSlice: () => {
        const file = path.join(checkFailDir, "docs/roadmap.md");
        fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("| todo | demo", "| done | demo"));
        return { usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  assert.equal(rFail.outcome, "blocked");
  const afterMd = fs.readFileSync(path.join(checkFailDir, "docs/roadmap.md"), "utf8");
  assert.match(afterMd, /<!--[\s\S]*\| S1\.1 \| Commented \| REQ-01 \| medium \| done \| fake \|[\s\S]*-->/, "HTML comment must stay untouched");
  assert.match(afterMd, /\| S1\.1 \| Cart \| REQ-01 \| medium \| in_progress \| demo/, "real row without trailing pipe must revert to in_progress");

  // #5: Omitting --milestone when M0 is done and M1 has a blocked slice must return blocked (NOT M0 milestone_demo).
  const multiDir = project({
    "a.js": "1\n",
    "docs/roadmap.md": `# Roadmap\nStatus: approved 2026-12-28\n\n### M0 — Base\n| Slice | Goal | Requirements | Status | Demo |\n| --- | --- | --- | --- | --- |\n| M0.1 | Setup | REQ-01 | done | ok |\n\n### M1 — Core\n| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |\n| --- | --- | --- | --- | --- | --- |\n| S1.1 | Auth | REQ-02 | medium | blocked | ok |\n`,
  });
  apply(multiDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(multiDir);
  const rMulti = await runFactoryLoop({ dir: multiDir, runner: {} });
  assert.equal(rMulti.outcome, "blocked", "blocked slice in M1 must not declare milestone_demo for M0");

  // #5: --dry-run without --milestone plans only the first unfinished milestone with in_progress before todo.
  const dryMulti = project({
    "a.js": "1\n",
    "docs/roadmap.md": `# Roadmap\nStatus: approved 2026-12-28\n\n### M1 — Core\n| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |\n| --- | --- | --- | --- | --- | --- |\n| S1.1 | A | REQ-01 | medium | todo | ok |\n| S1.2 | B | REQ-02 | medium | in_progress | ok |\n\n### M2 — Next\n| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |\n| --- | --- | --- | --- | --- | --- |\n| S2.1 | C | REQ-03 | medium | todo | ok |\n`,
  });
  apply(dryMulti, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dryMulti);
  const rDry = await runFactoryLoop({ dir: dryMulti, dryRun: true, runner: {} });
  assert.deepEqual(rDry.planned, ["S1.2", "S1.1"], "dry-run must order in_progress before todo within first unfinished milestone");

  // #8: is_error: true with empty result must still return a truthy error AND preserve total_cost_usd.
  const parsedErr = parseClaudeResult({
    stdout: JSON.stringify({ is_error: true, result: "", subtype: "error_max_budget_usd", total_cost_usd: 1.23 }),
    stderr: "",
    status: 0,
    error: null,
  }, 4);
  assert.ok(parsedErr.error, "is_error with empty result must be treated as an error");
  assert.equal(parsedErr.usd, 1.23);
});

test("factory-loop enforces forge-arch backpressure on retry and records failover runtime telemetry (Task 3)", async () => {
  const dir = project({
    "src/domain/cart.js": 'import { db } from "../infra/db.js";\nexport const x = () => db();\n',
    "src/infra/db.js": "export const db = () => 1;\n",
    "docs/roadmap.md": APPROVED_ROADMAP,
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  put(dir, {
    ".claude/forge.json": JSON.stringify({
      version: 1,
      mode: "shared",
      check: { command: "node -e 0" },
      holdout: false,
      arch: { layers: [{ from: "src/domain/**", forbid: ["src/infra/**"] }] },
    }),
  });
  commit(dir);

  const prompts = [];
  let attempt = 0;
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxSlices: 1,
    maxRetries: 2,
    runner: {
      runSlice: ({ slice, prompt }) => {
        prompts.push(prompt);
        attempt++;
        if (attempt === 2) put(dir, { "src/domain/cart.js": "export const x = () => 1;\n" });
        markDone(dir, slice.id);
        return { usd: 0.25, seconds: 3, runtime: attempt === 1 ? "codex" : "claude", failoverFrom: attempt === 1 ? "claude" : undefined, failoverTo: attempt === 1 ? "codex" : undefined, error: null };
      },
      runReviewer: () => ({ ready: true, findings: "", usd: 0.1, seconds: 1, error: null }),
    },
  });

  assert.equal(attempt, 2, "arch violation on attempt 1 must trigger retry");
  assert.match(prompts[1], /layer-violation|src\/domain\/cart\.js/);
  assert.equal(res.outcome, "max_slices_reached");
  assert.equal(res.runs[0].archPassed, false);
  assert.equal(res.runs[0].failoverFrom, "claude");
  assert.equal(res.runs[0].failoverTo, "codex");
  assert.equal(res.runs[1].archPassed, true);
});

test("factory-loop review regressions: reviewer error does NOT skip review on retry and records rev failover telemetry (I3)", async () => {
  const dir = project({
    "a.js": "1\n",
    "docs/roadmap.md": APPROVED_ROADMAP.replace("| S1.1 | Basic cart | REQ-01 | medium | todo | Adds item to cart |\n", ""),
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);

  let revCalls = 0;
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxRetries: 2,
    runner: {
      runSlice: ({ slice }) => { markDone(dir, slice.id); return { usd: 0.2, seconds: 2, error: null }; },
      runReviewer: () => {
        revCalls++;
        if (revCalls === 1) return { ready: false, findings: "HTTP 500", usd: 0.05, seconds: 1, error: "HTTP 500" };
        return { ready: true, findings: "", usd: 0.1, seconds: 2, runtime: "codex", failoverFrom: "claude", failoverTo: "codex", error: null };
      },
    },
  });
  assert.equal(revCalls, 2, "a reviewer error MUST NOT count as a review");
  assert.equal(res.outcome, "milestone_demo");
  assert.equal(res.runs.length, 1, "only the review runs again");
  assert.equal(res.runs[0].reviewFailoverFrom, "claude");
  assert.equal(res.runs[0].passed, true);
});

test("factory-loop v0.6 hardening: rollbackOnFail requires commitSlices even with worktree, and revertSliceToInProgress only rewrites Status column", async () => {
  const dir = project({
    "a.js": "1\n",
    "docs/roadmap.md": `# Delivery Roadmap: Shop
Status: approved 2026-12-28

## Milestones

### M1 — Core

| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | Basic cart | REQ-01 | medium | todo | done |
`,
  });
  apply(dir, "--mode", "shared", "--check", "node -e \"process.exit(1)\"", "--holdout", "off");
  commit(dir);

  // worktree: true + commitSlices: false + rollbackOnFail: true must be rejected.
  await assert.rejects(
    () => runFactoryLoop({ dir, milestone: "M1", worktree: true, commitSlices: false, rollbackOnFail: true, runner: {} }),
    /rollback-on-fail.*commit-slices/i,
  );

  // When PO Demo Criteria literally equals "done", rollback must revert Status column ONLY, preserving PO Demo Criteria.
  const r = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxRetries: 0,
    runner: {
      runSlice: () => {
        const f = path.join(dir, "docs/roadmap.md");
        fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("| todo | done |", "| done | done |"));
        return { usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  assert.equal(r.outcome, "blocked");
  const after = fs.readFileSync(path.join(dir, "docs/roadmap.md"), "utf8");
  assert.match(after, /\|\s*S1\.1\s*\|\s*Basic cart\s*\|\s*REQ-01\s*\|\s*medium\s*\|\s*in_progress\s*\|\s*done\s*\|/, "must revert Status column, NOT PO Demo Criteria");
});

test("factory-loop v0.7 gates: blocks/retries on test-integrity (.skip) and ui-gate (raw color), and rejects DAG cycles upfront", async () => {
  // 1. Test-integrity gate catches .skip( added on attempt 1, then passes on attempt 2.
  const dir = project({
    "tests/a.test.js": 'test("a", () => { assert.ok(true); });\n',
    "docs/roadmap.md": APPROVED_ROADMAP,
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);
  let tries = 0;
  const rInt = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxSlices: 1,
    maxRetries: 1,
    runner: {
      runSlice: ({ slice, prompt }) => {
        tries++;
        if (tries === 1) {
          put(dir, { "tests/a.test.js": 'test.skip("a", () => { assert.ok(true); });\n' });
        } else {
          assert.match(prompt, /test-skip-added/i);
          put(dir, { "tests/a.test.js": 'test("a", () => { assert.ok(true); assert.equal(1, 1); });\n' });
        }
        markDone(dir, slice.id);
        return { usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  assert.equal(rInt.outcome, "max_slices_reached");
  assert.equal(rInt.runs[0].testIntegrityPassed, false);
  assert.equal(rInt.runs[1].testIntegrityPassed, true);

  // 2. UI gate catches raw color on attempt 1, passes on attempt 2.
  const uiDir = project({
    "src/tokens.css": ":root { --ink: #111111; }\n",
    "docs/roadmap.md": APPROVED_ROADMAP,
  });
  apply(uiDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  const cfg = JSON.parse(fs.readFileSync(path.join(uiDir, ".claude/forge.json"), "utf8"));
  cfg.ui = { tokenFiles: ["src/tokens.css"] };
  put(uiDir, { ".claude/forge.json": JSON.stringify(cfg, null, 2) });
  commit(uiDir);
  let uiTries = 0;
  const rUi = await runFactoryLoop({
    dir: uiDir,
    milestone: "M1",
    maxSlices: 1,
    maxRetries: 1,
    runner: {
      runSlice: ({ slice, prompt }) => {
        uiTries++;
        if (uiTries === 1) put(uiDir, { "src/card.css": ".c { color: #ff00aa; }\n" });
        else {
          assert.match(prompt, /ui-raw-color/i);
          put(uiDir, { "src/card.css": ".c { color: var(--ink); }\n" });
        }
        markDone(uiDir, slice.id);
        return { usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  assert.equal(rUi.outcome, "max_slices_reached");
  assert.equal(rUi.runs[0].uiPassed, false);
  assert.equal(rUi.runs[1].uiPassed, true);

  // 3. Roadmap DAG cycle throws upfront before any session runs.
  const cycDir = project({
    "a.js": "1\n",
    "docs/roadmap.md": `# Roadmap\nStatus: approved\n## Milestones\n### M1 — Core\n| Slice | Goal | Depends | Status |\n| --- | --- | --- | --- |\n| S1.1 | A | S1.2 | todo |\n| S1.2 | B | S1.1 | todo |\n`,
  });
  apply(cycDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(cycDir);
  await assert.rejects(() => runFactoryLoop({ dir: cycDir, milestone: "M1", runner: {} }), /cycle/i);
});
