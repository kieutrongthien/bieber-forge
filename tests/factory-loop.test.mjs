// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runFactoryLoop } from "../scripts/factory-loop.mjs";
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
