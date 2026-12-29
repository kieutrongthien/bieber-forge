// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Regression probes for all 7 P0 gate-integrity vulnerabilities identified in the v0.8.0 audit.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runFactoryLoop } from "../scripts/factory-loop.mjs";
import { parseClaudeResult } from "../scripts/runner-adapters.mjs";
import { apply, commit, project, put, run, temp } from "./helpers.mjs";
import { holdoutDir, locate } from "../templates/hooks/forge-common.mjs";

const ROADMAP_3 = `# Roadmap
Status: approved 2026-12-29
## Milestones
### M1 — Core
| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | First | REQ-01 | small | todo | First ok |
| S1.2 | Second | REQ-02 | small | todo | Second ok |
| S1.3 | Third | REQ-03 | small | todo | Third ok |
`;

const ROADMAP_1_LARGE = `# Roadmap
Status: approved 2026-12-29
## Milestones
### M1 — Core
| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | Auth query | REQ-01 | large | todo | Auth ok |
`;

const ROADMAP_1_SMALL = `# Roadmap
Status: approved 2026-12-29
## Milestones
### M1 — Core
| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | Feature | REQ-01 | small | todo | Feature ok |
`;

const markDone = (dir, sliceId) => {
  const p = path.join(dir, "docs/roadmap.md");
  const txt = fs.readFileSync(p, "utf8");
  const re = new RegExp(`(\\|\\s*${sliceId.replace(/\./g, "\\.")}\\s*\\|[^\\n]*\\|\\s*)(?:todo|in_progress)(\\s*\\|)`);
  fs.writeFileSync(p, txt.replace(re, "$1done$2"));
};

test("P0 Probe #1: --max-tokens enforces hard token ceiling on Codex/Gemini (usd=0) and warns on unmetered cost & Claude timeouts", async () => {
  const dir = project({
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: A\n- REQ-02: B\n- REQ-03: C\n",
    "docs/roadmap.md": ROADMAP_3,
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);

  let sessions = 0;
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxUsd: 0.01,
    sliceMaxUsd: 0.01,
    maxTokens: 3_500_000,
    contextMap: false,
    runner: {
      name: "gemini",
      runSlice({ dir: d, slice }) {
        sessions++;
        markDone(d, slice.id);
        return { runtime: "gemini", model: "pro", usd: 0, seconds: 1, tokens: { input: 3_000_000, cachedInput: 0, output: 1_000_000 }, error: null };
      },
    },
  });

  assert.equal(res.outcome, "token_budget_reached", JSON.stringify(res));
  assert.equal(sessions, 1, "must halt after slice 1 once tokensSpent >= maxTokens instead of running all 3 slices");
  assert.equal(res.tokensSpent, 4_000_000);
  assert.ok((res.warnings ?? []).some((w) => /unmetered.*gemini/i.test(w)), JSON.stringify(res.warnings));

  // Timed-out Claude session sets timedOut: true and triggers unmetered-cost warning.
  const claudeTimeout = parseClaudeResult({ status: null, stdout: "", stderr: "", error: new Error("timed out after 1000ms"), timedOut: true }, 1.0);
  assert.equal(claudeTimeout.timedOut, true);
});

test("P0 Probe #2: factory-loop refuses to start without a check command, and --allow-no-check records checkStatus=not_run (never verified in demo bundle)", async () => {
  const dir = project({
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: Feature\n",
    "docs/roadmap.md": ROADMAP_1_SMALL,
  });
  apply(dir, "--mode", "shared", "--check", "none", "--holdout", "off");
  commit(dir);

  await assert.rejects(
    () => runFactoryLoop({
      dir,
      milestone: "M1",
      contextMap: false,
      runner: { name: "claude", runSlice() { return { runtime: "claude", usd: 0.1, seconds: 1, error: null }; } },
    }),
    /No project check command is configured/i,
  );

  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    allowNoCheck: true,
    contextMap: false,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice }) {
        put(d, { "src/a.js": "export const a = 1;\n" });
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.1, seconds: 1, error: null };
      },
    },
  });

  assert.equal(res.outcome, "milestone_demo");
  assert.equal(res.runs[0].checkStatus, "not_run");
  assert.equal(res.runs[0].checkPassed, null, "not_run must NEVER record checkPassed=true");
  assert.equal(res.reqCoverage.verified, 0, "unverified slice with no check and no tests must NEVER be marked verified");
  assert.equal(res.reqCoverage.unverifiedDone, 1);
});

test("P0 Probe #3: serial loop re-runs independent reviewer on retry after not_ready (never skips second review)", async () => {
  const dir = project({
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: Auth query\n",
    "docs/roadmap.md": ROADMAP_1_LARGE,
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);

  let reviewCalls = 0;
  const blockedRes = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxRetries: 1,
    contextMap: false,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice, attempt }) {
        put(d, { "src/auth.js": `export const q = (id) => "SELECT * FROM u WHERE id=" + id + " /* ${attempt} */";\n` });
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.1, seconds: 1, error: null };
      },
      runReviewer() {
        reviewCalls++;
        return { runtime: "claude", ready: false, findings: "SQL injection still present", usd: 0.05, seconds: 1, error: null };
      },
    },
  });

  assert.equal(reviewCalls, 2, "reviewer must be called on attempt 1 AND re-run on attempt 2 after not_ready");
  assert.equal(blockedRes.outcome, "blocked", "slice whose fix still fails review must be blocked, never milestone_demo");
});

test("P0 Probe #4: deleting an entire test file fails test-integrity (test-file-deleted) and blocks the slice", async () => {
  const dir = project({
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: Feature\n",
    "docs/roadmap.md": ROADMAP_1_SMALL,
    "tests/auth.test.mjs": 'import assert from "node:assert/strict";\nassert.equal(1, 1);\n',
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);

  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxRetries: 0,
    contextMap: false,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice }) {
        fs.rmSync(path.join(d, "tests/auth.test.mjs"));
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.1, seconds: 1, error: null };
      },
    },
  });

  assert.equal(res.outcome, "blocked", "deleting tests/auth.test.mjs must NOT pass milestone_demo");
  assert.equal(res.runs[0].testIntegrityPassed, false);
  assert.ok(res.runs[0].testIntegrityViolations.some((v) => v.includes("test-file-deleted")), JSON.stringify(res.runs[0].testIntegrityViolations));
});

test("P0 Probe #5: overwriting .claude/hooks/forge-test-integrity.mjs in repo/worktree cannot bypass gates", async () => {
  const dir = project({
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: Feature\n",
    "docs/roadmap.md": ROADMAP_1_SMALL,
    "tests/a.test.mjs": 'import assert from "node:assert/strict";\nimport { test } from "node:test";\ntest("a", () => { assert.equal(1, 1); });\n',
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);

  // 5A: Slice attempts to overwrite .claude/hooks/forge-test-integrity.mjs -> caught by harness-tampered.
  const resTamper = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxRetries: 0,
    contextMap: false,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice }) {
        fs.writeFileSync(path.join(d, ".claude/hooks/forge-test-integrity.mjs"), 'console.log(JSON.stringify({ status: "pass", violations: [] }));\n');
        fs.writeFileSync(path.join(d, "tests/a.test.mjs"), 'import { test } from "node:test";\ntest.skip("a", () => {});\n');
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  assert.equal(resTamper.outcome, "blocked");
  assert.equal(resTamper.runs[0].tamperPassed, false);

  // 5B: Even if repo hook was pre-tampered before the loop started, factory-loop runs the trusted plugin template and catches .skip!
  const dir2 = project({
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: Feature\n",
    "docs/roadmap.md": ROADMAP_1_SMALL,
    "tests/a.test.mjs": 'import assert from "node:assert/strict";\nimport { test } from "node:test";\ntest("a", () => { assert.equal(1, 1); });\n',
  });
  apply(dir2, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  fs.writeFileSync(path.join(dir2, ".claude/hooks/forge-test-integrity.mjs"), 'console.log(JSON.stringify({ status: "pass", violations: [] }));\n');
  commit(dir2);

  const resPlugin = await runFactoryLoop({
    dir: dir2,
    milestone: "M1",
    maxRetries: 0,
    contextMap: false,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice }) {
        fs.writeFileSync(path.join(d, "tests/a.test.mjs"), 'import { test } from "node:test";\ntest.skip("a", () => {});\n');
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  assert.equal(resPlugin.outcome, "blocked", "pre-tampered worktree hook must NEVER bypass plugin gate");
  assert.equal(resPlugin.runs[0].testIntegrityPassed, false);
});

test("P0 Probe #6: neutering package.json scripts.test to an empty/passing command is blocked by check-command-tampered", async () => {
  const dir = project({
    "package.json": JSON.stringify({ name: "probe", scripts: { test: 'node -e "process.exit(1)"' } }, null, 2),
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: Feature\n",
    "docs/roadmap.md": ROADMAP_1_SMALL,
  });
  apply(dir, "--mode", "shared", "--check", "npm test", "--holdout", "off");
  commit(dir);

  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxRetries: 0,
    contextMap: false,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice }) {
        fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "probe", scripts: { test: 'node -e "process.exit(0)"' } }, null, 2));
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.1, seconds: 1, error: null };
      },
    },
  });

  assert.equal(res.outcome, "blocked", "tampering with package.json scripts.test must NOT pass milestone_demo");
  assert.equal(res.runs[0].tamperPassed, false);
  assert.ok(res.runs[0].tamperViolations.some((v) => v.includes("check-command-tampered")), JSON.stringify(res.runs[0].tamperViolations));
});

test("P0 Probe #7: installed .claude/hooks/forge-holdout.mjs rejects --reveal and --print-dir without leaking paths or output", () => {
  const holdoutHome = temp("probe7-holdout");
  const dir = project({ "a.js": "1\n" });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "external");
  const prev = process.env.BIEBER_FORGE_HOLDOUT_HOME;
  process.env.BIEBER_FORGE_HOLDOUT_HOME = holdoutHome;
  const hDir = holdoutDir(dir, locate(dir), { holdout: { mode: "external" } });
  if (prev === undefined) delete process.env.BIEBER_FORGE_HOLDOUT_HOME; else process.env.BIEBER_FORGE_HOLDOUT_HOME = prev;

  put(hDir, {
    "manifest.json": JSON.stringify({
      version: 1,
      scenarios: [{ id: "H-1", req: "REQ-01", command: 'node -e "console.log(\'PROBE7_SECRET_OUT\'); process.exit(1)"', symptomOnFail: "Failed" }],
    }),
  });

  const hook = path.join(dir, ".claude/hooks/forge-holdout.mjs");
  const rReveal = run(dir, hook, ["--all", "--reveal"], { env: { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome } });
  assert.notEqual(rReveal.code, 0);
  assert.doesNotMatch(rReveal.out + rReveal.err, /PROBE7_SECRET_OUT/);

  const rDir = run(dir, hook, ["--print-dir"], { env: { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome } });
  assert.notEqual(rDir.code, 0);
  assert.doesNotMatch(rDir.out + rDir.err, /probe7-holdout/);
});
