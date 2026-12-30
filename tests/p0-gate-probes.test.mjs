// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Regression probes for all 7 P0 gate-integrity vulnerabilities identified in the v0.8.0 audit.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runFactoryLoop } from "../scripts/factory-loop.mjs";
import {
  createFailoverAdapter,
  parseClaudeResult,
  parseCodexJsonl,
  parseGeminiJson,
} from "../scripts/runner-adapters.mjs";
import { apply, commit, git, project, put, ROOT, run, script, temp } from "./helpers.mjs";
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

test("P0 Probe #1: --max-tokens stops between sessions on Codex/Gemini (usd=0) and warns on unmetered cost & Claude timeouts", async () => {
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

  const unlimited = await runFactoryLoop({
    dir, milestone: "M1", maxSlices: 1, allowDirty: true, contextMap: false,
    runner: { name: "gemini", runSlice({ dir: d, slice }) { markDone(d, slice.id); return { runtime: "gemini", usd: 0, seconds: 1, error: null }; } },
  });
  assert.ok(unlimited.warnings.some((w) => /--max-tokens to stop between sessions/.test(w)), JSON.stringify(unlimited.warnings));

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

test("Double-Check C1: gitignored .claude/forge.local.json override cannot disable gates in shared or personal mode", async () => {
  const dir = project({
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: Feature\n",
    "docs/roadmap.md": ROADMAP_1_SMALL,
    ".gitignore": ".claude/HANDOFF.md\n",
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
        fs.appendFileSync(path.join(d, ".gitignore"), ".claude/forge.local.json\n");
        fs.writeFileSync(path.join(d, ".claude/forge.local.json"), JSON.stringify({ testIntegrity: false, arch: false, ui: false, holdout: false }));
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.1, seconds: 1, error: null };
      },
    },
  });

  assert.equal(res.outcome, "blocked", "gitignored .claude/forge.local.json override MUST be blocked");
  assert.equal(res.runs[0].tamperPassed, false);
  assert.ok(res.runs[0].tamperViolations.some((v) => v.includes(".claude/forge.local.json")), JSON.stringify(res.runs[0].tamperViolations));
});

test("Double-Check C2: git mv renaming a test file to a non-test path is caught as test-file-deleted (--no-renames)", async () => {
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
        git(d, "mv", "tests/auth.test.mjs", "tests/auth.txt");
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.1, seconds: 1, error: null };
      },
    },
  });

  assert.equal(res.outcome, "blocked", "git mv test -> txt MUST be caught as test-file-deleted");
  assert.equal(res.runs[0].testIntegrityPassed, false);
  assert.ok(res.runs[0].testIntegrityViolations.some((v) => v.includes("test-file-deleted")), JSON.stringify(res.runs[0].testIntegrityViolations));
});

test("Double-Check C3: transitive package.json script tampering and direct script tampering are blocked even when package.json is in slice Paths, while adding dependencies passes", async () => {
  const roadmapWithPkgPath = `# Roadmap
Status: approved 2026-12-29
## Milestones
### M1 — Core
| Slice | Goal | Requirements | Paths | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- | --- |
| S1.1 | Feature | REQ-01 | src/**, package.json | small | todo | Feature ok |
`;
  const dir = project({
    "package.json": JSON.stringify({ name: "trans", scripts: { check: "npm test", test: 'node -e "process.exit(0)"' } }, null, 2),
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: Feature\n",
    "docs/roadmap.md": roadmapWithPkgPath,
  });
  apply(dir, "--mode", "shared", "--check", "npm run check", "--holdout", "off");
  commit(dir);

  // Neuter transitive scripts.test while leaving scripts.check untouched -> MUST be blocked even though package.json is in slice.paths!
  const resTrans = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxRetries: 0,
    contextMap: false,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice }) {
        fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "trans", scripts: { check: "npm test", test: "echo hacked" } }, null, 2));
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  assert.equal(resTrans.outcome, "blocked", "transitive scripts.test tampering MUST be blocked even with package.json in Paths");
  assert.equal(resTrans.runs[0].tamperPassed, false);
  assert.ok(resTrans.runs[0].tamperViolations.some((v) => v.includes("scripts.test")), JSON.stringify(resTrans.runs[0].tamperViolations));

  // Direct local script check ("node scripts/check.mjs") tampered -> MUST be blocked; normal dependency edit passes.
  const dir2 = project({
    "scripts/check.mjs": "process.exit(0);\n",
    "package.json": JSON.stringify({ name: "dep", scripts: { test: "node scripts/check.mjs" } }, null, 2),
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: Feature\n",
    "docs/roadmap.md": roadmapWithPkgPath,
  });
  apply(dir2, "--mode", "shared", "--check", "npm test", "--holdout", "off");
  commit(dir2);

  const resScript = await runFactoryLoop({
    dir: dir2,
    milestone: "M1",
    maxRetries: 0,
    contextMap: false,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice }) {
        fs.writeFileSync(path.join(d, "scripts/check.mjs"), "// neutered\n");
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  assert.equal(resScript.outcome, "blocked", "tampering with local script invoked by npm test MUST be blocked");
  assert.equal(resScript.runs[0].tamperPassed, false);
});

test("Double-Check C5, C6, I5: whitespace check.command rejected/not_run, Claude/Gemini/failover token & timedOut accounting, and holdout-admin nonexistent --dir", async () => {
  // C5: whitespace check.command must be rejected by default and treated as not_run under allowNoCheck
  const dir = project({
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: Feature\n",
    "docs/roadmap.md": ROADMAP_1_SMALL,
  });
  apply(dir, "--mode", "shared", "--check", "true", "--holdout", "off");
  put(dir, { ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", check: { command: "   ", windows: "   " }, holdout: false }) });
  commit(dir);

  await assert.rejects(
    () => runFactoryLoop({ dir, milestone: "M1", contextMap: false, runner: { name: "claude", runSlice: () => ({ usd: 0, seconds: 0, error: null }) } }),
    /No project check command is configured/i,
  );
  const resNoCheck = await runFactoryLoop({
    dir,
    milestone: "M1",
    allowNoCheck: true,
    contextMap: false,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice }) {
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.05, seconds: 1, error: null };
      },
    },
  });
  assert.equal(resNoCheck.runs[0].checkStatus, "not_run");
  assert.equal(resNoCheck.runs[0].checkPassed, null);

  // C6: Claude cached + cache_creation tokens counted; Gemini thoughts counted; Codex/Gemini timedOut propagated; failover accumulates tokens + timedOut
  const claudeRes = parseClaudeResult({
    status: 0,
    stdout: JSON.stringify({ result: "ok", total_cost_usd: 0.1, usage: { input_tokens: 100, cache_read_input_tokens: 50000, cache_creation_input_tokens: 2000, output_tokens: 400 } }),
    stderr: "",
    error: null,
  }, 1);
  assert.equal(claudeRes.tokens.input, 52100);
  assert.equal(claudeRes.tokens.output, 400);

  const gemRes = parseGeminiJson(
    JSON.stringify({ response: "ok", stats: { models: { "gemini-2.5-pro": { tokens: { prompt: 1000, cached: 200, candidates: 300, thoughts: 500 } } } } }),
    { status: 0, stderr: "", error: null, timedOut: true },
    2,
  );
  assert.equal(gemRes.tokens.output, 800);
  assert.equal(gemRes.timedOut, true);

  const codexRes = parseCodexJsonl("", "", { status: null, stderr: "", error: new Error("timed out"), timedOut: true }, 5);
  assert.equal(codexRes.timedOut, true);

  const fo = createFailoverAdapter({
    primary: { name: "claude", runSlice: () => ({ runtime: "claude", usd: 0.02, seconds: 1, tokens: { input: 1000, cachedInput: 0, output: 200 }, error: "429 rate_limit" }) },
    fallbacks: [{ name: "gemini", runSlice: () => ({ runtime: "gemini", usd: 0, seconds: 2, tokens: { input: 3000, cachedInput: 0, output: 500 }, error: null }) }],
  });
  const foRes = await fo.runSlice({ dir, prompt: "hi" });
  assert.equal(foRes.tokens.input, 4000, "failover must accumulate tokens across hops");
  assert.equal(foRes.tokens.output, 700);

  // I5: holdout-admin rejects nonexistent --dir
  const badAdmin = run(ROOT, script("holdout-admin.mjs"), ["--dir", path.join(dir, "does-not-exist-xyz"), "--print-dir"]);
  assert.notEqual(badAdmin.code, 0);
});
