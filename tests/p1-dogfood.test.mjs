// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// What a real run from init to release with headless Claude Code found, and stub runners missed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runFactoryLoop } from "../scripts/factory-loop.mjs";
import { createClaudeAdapter, parseClaudeResult } from "../scripts/runner-adapters.mjs";
import { parseRoadmap } from "../scripts/roadmap-lib.mjs";
import { buildTraceMatrix } from "../scripts/trace-matrix.mjs";
import { commitSlice, createLoopWorktree, createWorkerWorktree, removeLoopWorktree } from "../scripts/worktree-lib.mjs";
import { apply, commit, git, project, put, run, script, temp } from "./helpers.mjs";

const roadmap = (risk = "small", status = "todo") => `# Roadmap
Status: approved 2026-12-29
## Milestones
### M1 — Core
| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | Add up a bill | REQ-01 | ${risk} | ${status} | The total is shown |
`;

function app({ risk, check = "node -e 0" } = {}) {
  const dir = project({ "docs/roadmap.md": roadmap(risk), "docs/project-brief.md": "# Brief\n\n- **REQ-01** Add up a shared bill\n" });
  apply(dir, "--mode", "shared", "--check", check, "--holdout", "off");
  commit(dir);
  return dir;
}

const markDone = (dir) => {
  const file = path.join(dir, "docs/roadmap.md");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/\| (todo|in_progress) \|/, "| done |"));
};

const handoff = (dir) => fs.readFileSync(path.join(dir, ".claude/HANDOFF.md"), "utf8");

/** Each step plays one session. It returns the last message of that session. */
async function loop(dir, steps, { review, ...options } = {}) {
  const calls = [];
  const reviews = [];
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxSlices: 1,
    maxRetries: steps.length - 1,
    contextMap: false,
    ...options,
    runner: {
      name: "claude",
      runSlice(args) {
        calls.push(args);
        const text = steps[calls.length - 1](args.dir) ?? "";
        return { runtime: "claude", usd: 0.1, seconds: 1, text, error: null };
      },
      ...(review ? { runReviewer(args) { reviews.push(args); return { ready: true, findings: "", usd: 0.1, seconds: 1, error: null }; } } : {}),
    },
  });
  return { res, calls, reviews };
}

const build = (d) => { put(d, { "a.js": "1" }); markDone(d); };

test("a State: blocked left by the last run does not stop the next one", async () => {
  const dir = app();
  put(dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: blocked\n\n## Open PO Questions / Blockers\n\n- old question\n" });
  const { res } = await loop(dir, [build]);
  assert.equal(res.outcome, "max_slices_reached", JSON.stringify(res));
  assert.equal(res.runs[0].checkStatus, "passed");
});

test("a worker that cannot write HANDOFF reports a blocker in its last message", async () => {
  for (const options of [{}, { parallel: 2 }]) {
    const dir = app();
    const { res, calls } = await loop(dir, [() => "I stopped.\nFORGE-BLOCKED: Which VAT rate applies?"], { maxRetries: 2, ...options });
    assert.equal(res.outcome, "blocked", `${JSON.stringify(options)} ${JSON.stringify(res)}`);
    assert.equal(calls.length, 1);
    assert.match(res.reason, /Which VAT rate applies\?/);
    // A parallel run keeps its handoff in its own integration worktree.
    assert.match(handoff(res.worktreeDir ?? dir), /State: blocked[\s\S]*Which VAT rate applies\?/);
    assert.match(calls[0].prompt, /FORGE-BLOCKED:/);
  }
});

test("a session that changes nothing is not retried", async () => {
  for (const options of [{}, { parallel: 2 }]) {
    const { res, calls } = await loop(app(), [() => {}, build, build], options);
    assert.equal(res.outcome, "blocked", `${JSON.stringify(options)} ${JSON.stringify(res)}`);
    assert.equal(calls.length, 1);
    assert.match(res.reason, /changed no file/i);
  }
});

test("workers are allowed to run the check command of the project", async () => {
  const { calls } = await loop(app({ check: "node -e 0" }), [build]);
  assert.deepEqual(calls[0].allowedTools.filter((r) => r.includes("node -e 0")), ["Bash(node -e 0)", "PowerShell(node -e 0)"]);
});

/** A stand-in for the claude binary that records how it was called. */
function fakeClaude(stderr = "") {
  const dir = temp("cli");
  const seen = path.join(dir, "args.json");
  put(dir, { "claude.cmd": '@"%~dp0\\claude.mjs" %*\r\n', "claude.mjs": `#!/usr/bin/env node\nimport fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(2)));\nprocess.stderr.write(${JSON.stringify(stderr)});\nprocess.stdout.write(JSON.stringify({ result: "ok", total_cost_usd: 0 }));\n` });
  fs.chmodSync(path.join(dir, "claude.mjs"), 0o755);
  return { dir, bin: path.join(dir, process.platform === "win32" ? "claude.cmd" : "claude.mjs"), args: () => JSON.parse(fs.readFileSync(seen, "utf8")) };
}

test("the Claude adapter passes the rules to the session, and can always read the plugin", async (t) => {
  const fake = fakeClaude();
  const before = process.env.CLAUDE_BIN;
  process.env.CLAUDE_BIN = fake.bin;
  t.after(() => { if (before === undefined) delete process.env.CLAUDE_BIN; else process.env.CLAUDE_BIN = before; });
  await createClaudeAdapter({ pluginDir: fake.dir }).runSlice({ dir: fake.dir, prompt: "p", maxUsd: 1, allowedTools: ["Bash(npm test)"] });
  const args = fake.args();
  const rules = args.slice(args.indexOf("--allowedTools") + 1);
  assert.equal(rules[0], "Bash(npm test)");
  assert.match(rules[1], /^Read\(\/\/.+\/\*\*\)$/);
  assert.ok(!rules[1].includes("\\"), rules[1]);
});

test("ignored permission rules of an untrusted folder are reported, not swallowed", () => {
  const res = parseClaudeResult({ status: 0, stdout: JSON.stringify({ result: "ok" }), stderr: "Ignoring 7 permissions.allow entries from .claude/settings.json: this workspace has not been trusted. Run it once.\n" }, 1);
  assert.match(res.warning, /has not been trusted/);
});

test("the reviewer is told what the gates already proved", async () => {
  const { reviews } = await loop(app({ risk: "large" }), [build], { review: true });
  assert.match(reviews[0].proof, /node -e 0.*exit 0/);
});

test("worktrees are outside .git, which Claude Code will not edit", () => {
  const dir = app();
  const loopWt = createLoopWorktree(dir, { milestone: "M1" });
  const worker = createWorkerWorktree(dir, { sliceId: "S1.1" });
  for (const wt of [loopWt, worker]) {
    assert.ok(!wt.worktreeDir.split(path.sep).includes(".git"), wt.worktreeDir);
    assert.ok(wt.worktreeDir.startsWith(process.env.BIEBER_FORGE_WORKTREE_HOME), wt.worktreeDir);
    removeLoopWorktree(dir, wt.worktreeRoot, wt.branch);
  }
});

test("a range of requirements means every requirement in it", () => {
  const reqs = (cell) => parseRoadmap(roadmap().replace("REQ-01 |", `${cell} |`)).milestones[0].slices[0].reqs;
  const all = ["REQ-01", "REQ-02", "REQ-03"];
  for (const cell of ["REQ-01 to REQ-03", "REQ-01..REQ-03", "REQ-01–REQ-03", "REQ-01 - 03", "REQ-01-03", "REQ-01 đến REQ-03"]) assert.deepEqual(reqs(cell), all, cell);
  assert.deepEqual(reqs("REQ-01 to REQ-03, REQ-07"), [...all, "REQ-07"]);
  assert.deepEqual(reqs("REQ-03 - REQ-01"), ["REQ-03", "REQ-01"]);
});

test("the demo bundle says what each requirement asks and how to try it", () => {
  const dir = app();
  markDone(dir);
  const { markdown } = buildTraceMatrix(dir, { milestone: "M1" });
  assert.match(markdown, /\| REQ-01 \| Add up a shared bill \|/);
  assert.match(markdown, /## How to Try It[\s\S]*S1\.1[\s\S]*The total is shown/);
});

test("committing a slice cuts the subject between words and drops its finished work file", () => {
  const dir = app();
  put(dir, { "docs/work/S1.1-total.md": "plan", "docs/work/S1.2-next.md": "plan", "a.js": "1" });
  const goal = "Sample trip checked by hand, damaged-file and leftover-lock drills, review of the messages";
  commitSlice(dir, { sliceId: "S1.1", goal });
  const subject = git(dir, "log", "-1", "--format=%s").trim();
  assert.ok(subject.length <= 72, subject);
  assert.ok(goal.startsWith(subject.slice("feat(S1.1): ".length)), subject);
  assert.match(goal.slice(subject.length - "feat(S1.1): ".length), /^[ ,]/);
  assert.ok(!fs.existsSync(path.join(dir, "docs/work/S1.1-total.md")));
  assert.ok(fs.existsSync(path.join(dir, "docs/work/S1.2-next.md")));
});

test("audit takes --dir and refuses options it does not know", () => {
  const dir = app();
  const ok = run(dir, script("audit.mjs"), ["--dir", dir]);
  assert.ok(!ok.json().findings.some((f) => f.code === "no-git"), ok.out);
  const bad = run(dir, script("audit.mjs"), ["--folder", dir]);
  assert.notEqual(bad.code, 0);
  assert.match(bad.err, /folder/);
});

test("apply writes the architecture rules, so that no agent has to edit forge.json", () => {
  const dir = app();
  put(dir, { "arch.json": JSON.stringify({ noCycles: true, maxFileLines: 300 }) });
  apply(dir, "--arch", path.join(dir, "arch.json"));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, ".claude/forge.json"), "utf8")).arch, { noCycles: true, maxFileLines: 300 });
});

test("the next step after a block says what to do with uncommitted files", async () => {
  const dir = app();
  await loop(dir, [(d) => { put(d, { "a.js": "1" }); return "FORGE-BLOCKED: q"; }]);
  assert.match(handoff(dir), /--allow-dirty/);
});

test("a worker is told not to commit when the loop commits", async () => {
  const note = /Do not run git add or git commit/;
  for (const options of [{ commitSlices: true }, { parallel: 2 }, { worktree: true }]) {
    assert.match((await loop(app(), [build], options)).calls[0].prompt, note, JSON.stringify(options));
  }
  assert.doesNotMatch((await loop(app(), [build])).calls[0].prompt, note);
});

const twoSlices = `# Roadmap
Status: approved 2026-12-29
## Milestones
### M1 — Core
| Slice | Goal | Requirements | Risk | Status | Depends | Paths | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1.1 | First | REQ-01 | large | todo | - | a/** | ok |
| S1.2 | Second | REQ-01 | small | todo | - | b/** | ok |
`;

test("a review waits for siblings instead of running on the crumbs they left", async () => {
  const dir = app();
  put(dir, { "docs/roadmap.md": twoSlices });
  commit(dir);
  const budgets = [];
  const res = await runFactoryLoop({
    dir, milestone: "M1", parallel: 2, maxUsd: 2.05, sliceMaxUsd: 1, maxRetries: 0, contextMap: false,
    runner: {
      name: "claude",
      async runSlice({ dir: d, slice }) {
        const first = slice.id === "S1.1";
        // The sibling keeps its reservation while the first slice reaches its review.
        if (!first) await new Promise((r) => setTimeout(r, 6000));
        put(d, { [first ? "a/x.js" : "b/x.js"]: "1" });
        return { runtime: "claude", usd: first ? 0.95 : 0.1, seconds: 1, error: null };
      },
      async runReviewer({ maxUsd }) { budgets.push(maxUsd); return { ready: true, findings: "", usd: 0.1, seconds: 1, error: null }; },
    },
  });
  assert.equal(budgets.length, 1, JSON.stringify(res));
  assert.ok(budgets[0] >= 0.25, `review got $${budgets[0]}`);
  assert.equal(res.outcome, "milestone_demo", JSON.stringify(res));
});

test("a review that the budget cannot pay stops the run instead of failing the slice", async () => {
  for (const options of [{}, { parallel: 2 }]) {
    const budgets = [];
    const res = await runFactoryLoop({
      dir: app({ risk: "large" }), milestone: "M1", maxUsd: 1, sliceMaxUsd: 1, maxRetries: 1, contextMap: false, ...options,
      runner: {
        name: "claude",
        runSlice({ dir: d }) { build(d); return { runtime: "claude", usd: 0.9, seconds: 1, error: null }; },
        runReviewer({ maxUsd }) { budgets.push(maxUsd); return { ready: false, findings: "error_max_budget_usd", usd: 0, seconds: 1, error: "error_max_budget_usd" }; },
      },
    });
    assert.equal(res.outcome, "budget_reached", `${JSON.stringify(options)} ${JSON.stringify(res)}`);
    assert.deepEqual(budgets, [], JSON.stringify(options));
    assert.equal(res.runs.length, 1);
  }
});

test("the worker prompt warns about cd before git and says nothing false about pipes", async () => {
  const prompt = (await loop(app(), [build])).calls[0].prompt;
  assert.match(prompt, /Run the project check as `node -e 0`/);
  assert.match(prompt, /do not start a command with cd/);
  assert.doesNotMatch(prompt, /pipes/);
});

test("the worker is told that the loop maintains the handoff", async () => {
  for (const options of [{}, { parallel: 2 }]) {
    const prompt = (await loop(app(), [build], options)).calls[0].prompt;
    assert.match(prompt, /Do not write \.claude\/HANDOFF\.md/, JSON.stringify(options));
    assert.doesNotMatch(prompt, /update \.claude\/HANDOFF\.md/, JSON.stringify(options));
  }
});

/** Two slices, the second after the first, each in its own folder. One session costs $0.10 and 100 tokens. */
async function twoSliceRun(options, before = null) {
  const dir = app();
  put(dir, { "docs/roadmap.md": twoSlices.replace("| - | b/** |", "| S1.1 | b/** |") });
  commit(dir);
  if (before) put(dir, { ".claude/HANDOFF.md": before });
  const res = await runFactoryLoop({
    dir, milestone: "M1", contextMap: false, ...options,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice }) {
        put(d, { [slice.id === "S1.1" ? "a/x.js" : "b/x.js"]: "1" });
        markDone(d);
        return { runtime: "claude", usd: 0.1, seconds: 1, tokens: { input: 100, output: 0 }, error: null };
      },
    },
  });
  return { dir, res };
}

test("a run that ends on a limit leaves a handoff that says so", async () => {
  const limits = { budget_reached: { maxUsd: 0.3 }, token_budget_reached: { maxTokens: 50 }, max_slices_reached: { maxSlices: 1 } };
  for (const [outcome, limit] of Object.entries(limits)) {
    for (const mode of [{}, { worktree: true }, { parallel: 2 }]) {
      const label = `${outcome} ${JSON.stringify(mode)}`;
      const { dir, res } = await twoSliceRun({ ...limit, ...mode });
      assert.equal(res.outcome, outcome, `${label} ${JSON.stringify(res)}`);
      assert.match(handoff(dir), /^State: active$/m, label);
      assert.match(handoff(dir), /^Slice: S1\.2$/m, label);
      assert.match(handoff(dir), /run factory-loop again to go on with S1\.2/, label);
      assert.doesNotMatch(handoff(dir), /Resolve the blocker/, label);
    }
  }
});

test("a worktree run leaves its handoff in the main checkout too", async () => {
  const stale = "# Handoff\n\nUpdated: 2026-12-29 08:00 UTC (factory-loop)\nState: blocked\n";
  const idle = "# Handoff\n\nUpdated: 2026-12-29\nState: idle\n";
  for (const [mode, before] of [[{ worktree: true }, null], [{ worktree: true }, stale], [{ parallel: 2 }, idle]]) {
    const { dir, res } = await twoSliceRun(mode, before);
    assert.equal(res.outcome, "milestone_demo", JSON.stringify(res));
    assert.match(handoff(dir), /^State: milestone_demo$/m);
    assert.ok(handoff(dir).includes(`Branch: ${res.worktreeBranch}`));
    assert.ok(handoff(dir).includes(`Worktree: ${res.worktreeDir}`));
    assert.equal(git(dir, "status", "--porcelain"), "", "the main checkout stays clean");
  }
});

test("a worktree run keeps a handoff that a person wrote", async () => {
  const before = "# Handoff\n\nUpdated: 2026-12-30\nState: active\n";
  for (const mode of [{ worktree: true }, { parallel: 2 }]) {
    const { dir, res } = await twoSliceRun(mode, before);
    assert.equal(handoff(dir), before);
    assert.ok(res.warnings?.some((w) => w.includes(path.join(res.worktreeDir, ".claude", "HANDOFF.md"))), JSON.stringify(res.warnings));
  }
});

/** One large slice whose reviews end the way `verdicts` says, in order. */
async function reviewed(verdicts, { sliceUsd = 0.1, ...options } = {}) {
  const budgets = [];
  let slices = 0;
  const res = await runFactoryLoop({
    dir: app({ risk: "large" }), milestone: "M1", maxRetries: 1, contextMap: false, ...options,
    runner: {
      name: "claude",
      runSlice({ dir: d }) { slices++; build(d); put(d, { "a.js": String(slices) }); return { runtime: "claude", usd: sliceUsd, seconds: 1, error: null }; },
      runReviewer({ maxUsd }) {
        budgets.push(maxUsd);
        return { ready: true, findings: "", usd: 0.1, seconds: 1, error: null, ...verdicts[budgets.length - 1] };
      },
    },
  });
  return { res, slices, reviews: budgets.length, budgets };
}
const crash = { ready: false, error: "socket hang up" };

for (const [mode, options] of Object.entries({ serial: {}, parallel: { parallel: 2 } })) {
  test(`${mode}: a reviewer that crashes once is asked again, and the slice is not rebuilt`, async () => {
    const { res, slices, reviews } = await reviewed([crash, {}], options);
    assert.deepEqual([slices, reviews, res.outcome], [1, 2, "milestone_demo"], JSON.stringify(res));
    assert.equal(res.runs[0].reviewError, undefined);
    assert.ok(Math.abs(res.spent - 0.3) < 1e-9, `both reviews are paid: ${res.spent}`);
  });

  test(`${mode}: a reviewer that crashes twice blocks the run without rebuilding the slice`, async () => {
    const { res, slices, reviews } = await reviewed([crash, crash], options);
    assert.deepEqual([slices, reviews, res.outcome], [1, 2, "blocked"], JSON.stringify(res));
    assert.match(res.reason, /^Slice S1\.1 passed its gates, but the reviewer failed twice: socket hang up/);
  });

  test(`${mode}: a review that runs out of money ends the run and names the limits to raise`, async () => {
    const { res, slices, reviews } = await reviewed([{ ready: false, error: "error_max_budget_usd" }], options);
    assert.deepEqual([slices, reviews, res.outcome], [1, 1, "budget_reached"], JSON.stringify(res));
    assert.match(res.reason, /S1\.1.*\$3\.00.*--slice-max-usd.*--max-usd/);
  });

  test(`${mode}: the second review stays inside the budget`, async () => {
    const { res, budgets } = await reviewed([{ ...crash, usd: 0.7 }, {}], { maxUsd: 2, sliceMaxUsd: 1, sliceUsd: 0.4, ...options });
    assert.equal(budgets.length, 2, JSON.stringify(res));
    assert.ok(budgets[1] <= 0.9 + 1e-9, `second review got $${budgets[1]}`);
  });

  test(`${mode}: a second review that the budget cannot pay is not started`, async () => {
    const { res, slices, reviews } = await reviewed([{ ...crash, usd: 0.7 }], { maxUsd: 1.2, sliceMaxUsd: 1, sliceUsd: 0.4, ...options });
    assert.deepEqual([slices, reviews, res.outcome], [1, 1, "budget_reached"], JSON.stringify(res));
  });

  test(`${mode}: a token limit reached by the first review stops before the second`, async () => {
    const { res, slices, reviews } = await reviewed([{ ...crash, tokens: { input: 900, output: 200 } }], { maxTokens: 1000, ...options });
    assert.deepEqual([slices, reviews, res.outcome], [1, 1, "token_budget_reached"], JSON.stringify(res));
  });
}

test("a run stopped by a sibling during the second review does not blame the reviewer", async () => {
  const dir = app();
  put(dir, { "docs/roadmap.md": twoSlices });
  commit(dir);
  let reviews = 0;
  let secondReview;
  const inSecondReview = new Promise((r) => { secondReview = r; });
  const res = await runFactoryLoop({
    dir, milestone: "M1", parallel: 2, maxRetries: 0, contextMap: false,
    runner: {
      name: "claude",
      async runSlice({ dir: d, slice, signal }) {
        if (slice.id === "S1.1") put(d, { "a/x.js": "1" });
        else await Promise.race([inSecondReview, new Promise((r) => signal.addEventListener("abort", r, { once: true }))]);
        // Only a fault of the loop itself still stops the slices beside it.
        if (slice.id !== "S1.1") throw new Error("git is gone");
        return { runtime: "claude", usd: 0.1, seconds: 1, text: "", error: null };
      },
      async runReviewer({ signal }) {
        if (++reviews === 1) return { ...crash, findings: "", usd: 0.1, seconds: 1 };
        secondReview();
        if (!signal.aborted) await new Promise((r) => signal.addEventListener("abort", r, { once: true }));
        return { ready: false, findings: "aborted", usd: 0, seconds: 1, error: "aborted", aborted: true };
      },
    },
  });
  assert.deepEqual([reviews, res.outcome, res.reason], [2, "blocked", "Worker error: git is gone"]);
});

test("a worker is told what stopped the last run on its slice", async () => {
  const blocked = "# Handoff\n\nState: blocked\nSlice: S1.1\n\n## Open PO Questions / Blockers\n\n- Who may cancel\n  a `booking`?\n";
  for (const mode of [{}, { worktree: true }, { parallel: 2 }]) {
    const dir = app();
    put(dir, { ".claude/HANDOFF.md": blocked });
    // In the serial loop the first session does not mark the slice done, so a second one follows.
    const { calls } = await loop(dir, [(d) => { put(d, { "a.js": "0" }); return ""; }, build], mode);
    const label = JSON.stringify(mode);
    assert.match(calls[0].prompt, /The last run stopped on this slice: "[^\n]*Who may cancel a `booking`\?"/, label);
    if (calls[1]) assert.doesNotMatch(calls[1].prompt, /The last run stopped/, label);
  }
});

test("a block of another slice, or no block, adds nothing to the prompt", async () => {
  const other = "# Handoff\n\nState: blocked\nSlice: S1.10\n\n## Open PO Questions / Blockers\n\n- Which color?\n";
  const active = other.replace("blocked", "active").replace("S1.10", "S1.1");
  for (const before of [other, active, null]) {
    const dir = app();
    if (before) put(dir, { ".claude/HANDOFF.md": before });
    assert.doesNotMatch((await loop(dir, [build])).calls[0].prompt, /The last run stopped/);
  }
});

test("a question asked in a worktree run reaches the next run", async () => {
  const dir = app();
  await loop(dir, [() => "FORGE-BLOCKED: Which VAT rate applies?"], { worktree: true });
  const { calls } = await loop(dir, [build], { worktree: true });
  assert.match(calls[0].prompt, /The last run stopped on this slice: "[^\n]*Which VAT rate applies\?"/);
});

test("--allow-tool rules reach the workers after the check rules, and never the reviewer", async () => {
  const allowTools = ["Bash(node a.js *)", "Bash(npm start)"];
  for (const mode of [{}, { parallel: 2 }]) {
    const { res, calls, reviews } = await loop(app({ risk: "large" }), [build], { allowTools, review: true, ...mode });
    assert.deepEqual(calls[0].allowedTools.slice(-2), allowTools, JSON.stringify(mode));
    assert.ok(calls[0].allowedTools.includes("Bash(node -e 0)"));
    assert.equal(reviews.length, 1);
    assert.equal(JSON.stringify(reviews[0]).includes("npm start"), false);
    assert.equal(res.warnings, undefined);
  }
});

test("an empty --allow-tool is refused, and one for another runtime is reported", async () => {
  const dir = app();
  await assert.rejects(runFactoryLoop({ dir, allowTools: ["Bash(npm start)", " "], runner: {} }), /--allow-tool/);
  const cli = run(dir, script("factory-loop.mjs"), ["--dir", dir, "--allow-tool", "Bash(npm start)", "--allow-tool", ""]);
  assert.equal(cli.code, 1);
  assert.match(cli.err, /--allow-tool/);
  const res = await runFactoryLoop({
    dir, milestone: "M1", maxSlices: 1, contextMap: false, allowTools: ["Bash(npm start)"],
    runner: { name: "codex", runSlice({ dir: d }) { build(d); return { runtime: "codex", usd: 0.1, seconds: 1, error: null }; } },
  });
  assert.ok(res.warnings.some((w) => /--allow-tool.*codex/.test(w)), JSON.stringify(res.warnings));
});

test("two reviews that wait for the same money do not both get it", async () => {
  const dir = app();
  put(dir, { "docs/roadmap.md": `${twoSlices.replace("| REQ-01 | small | todo | - | b/** |", "| REQ-01 | large | todo | - | b/** |")}| S1.3 | Third | REQ-01 | small | todo | - | c/** | ok |\n` });
  commit(dir);
  const budgets = [];
  const res = await runFactoryLoop({
    dir, milestone: "M1", parallel: 3, maxUsd: 3, sliceMaxUsd: 1, maxRetries: 0, contextMap: false,
    runner: {
      name: "claude",
      async runSlice({ dir: d, slice }) {
        const small = slice.id === "S1.3";
        // Both large slices reach their review while this one still holds its reservation.
        if (small) await new Promise((r) => setTimeout(r, 7000));
        put(d, { [`${{ "S1.1": "a", "S1.2": "b", "S1.3": "c" }[slice.id]}/x.js`]: "1" });
        return { runtime: "claude", usd: small ? 0.2 : 1, seconds: 1, error: null };
      },
      async runReviewer({ maxUsd }) {
        budgets.push(maxUsd);
        await new Promise((r) => setTimeout(r, 200));
        return { ready: true, findings: "", usd: maxUsd, seconds: 1, error: null };
      },
    },
  });
  assert.ok(res.spent <= 3 + 1e-9, `spent $${res.spent} of $3, reviews got ${JSON.stringify(budgets)}`);
  assert.equal(budgets.length, 1);
});

/** Runs the loop with one answer for each slice: a text ends the session with it, null builds the slice. */
async function answered(dir, answers, options = {}) {
  const prompts = {};
  const res = await runFactoryLoop({
    dir, milestone: "M1", maxRetries: 0, contextMap: false, ...options,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice, prompt }) {
        const n = (prompts[slice.id] ??= []).push(prompt);
        const answer = [answers[slice.id]].flat()[n - 1];
        if (answer?.error) return { runtime: "claude", usd: 0.1, seconds: 1, text: "", error: answer.error };
        if (!answer) { put(d, { [slice.id === "S1.1" ? "a/x.js" : "b/x.js"]: String(Math.random()) }); if (!options.parallel) markDone(d); }
        return { runtime: "claude", usd: 0.1, seconds: 1, text: answer ?? "", error: null };
      },
    },
  });
  return { res, prompts };
}
const twoSliceApp = (handoffText = null) => {
  const dir = app();
  put(dir, { "docs/roadmap.md": twoSlices });
  commit(dir);
  if (handoffText) put(dir, { ".claude/HANDOFF.md": handoffText });
  return dir;
};
const vat = "FORGE-BLOCKED: Which VAT rate?";
const toldVat = /The last run stopped on this slice: "[^\n]*Which VAT rate\?"/;

test("the handoff of a worktree run says to merge before the next run", async () => {
  for (const mode of [{ worktree: true }, { parallel: 2 }]) {
    const { dir, res } = await twoSliceRun({ maxSlices: 1, ...mode });
    const step = handoff(dir).split("## Exact Next Step")[1];
    assert.ok(step.indexOf(`merge branch \`${res.worktreeBranch}\``) > 0, handoff(dir));
    assert.ok(step.indexOf("merge branch") < step.indexOf("run factory-loop again"));
  }
});

test("the handoff that design wrote for this milestone is replaced, with a backup", async () => {
  const before = "# Handoff\n\nUpdated: 2026-12-30 (Claude Code)\nState: active\nMilestone: M1 - Core\nSlice: S1.1 - First\n\n## Dead Ends Tried\n\n- sqlite\n";
  for (const mode of [{}, { worktree: true }]) {
    const { dir, res } = await twoSliceRun(mode, before);
    assert.match(handoff(dir), /^State: milestone_demo$/m, JSON.stringify(mode));
    const backup = res.warnings?.map((w) => w.match(/saved to (.+\.md)/)?.[1]).find(Boolean);
    assert.ok(backup, JSON.stringify(res.warnings));
    assert.equal(fs.readFileSync(backup, "utf8"), before);
  }
});

test("a question reaches the next run also when the handoff belongs to somebody else", async () => {
  const mine = "# Handoff\n\nUpdated: 2026-12-30\nState: active\nMilestone: M9\n";
  const dir = twoSliceApp(mine);
  await answered(dir, { "S1.1": vat }, { worktree: true });
  assert.equal(handoff(dir), mine);
  const { prompts } = await answered(dir, {}, { worktree: true, maxSlices: 1 });
  assert.match(prompts["S1.1"][0], toldVat);
});

test("a question stays until its slice is built, not only for one run", async () => {
  const dir = twoSliceApp();
  await answered(dir, { "S1.1": null, "S1.2": vat }, { commitSlices: true });
  // The first run built S1.1 and stopped on S1.2. Now another slice comes first.
  put(dir, { "docs/roadmap.md": twoSlices });
  commit(dir);
  const other = await answered(dir, {}, { maxSlices: 1, commitSlices: true });
  assert.deepEqual(Object.keys(other.prompts), ["S1.1"]);
  assert.doesNotMatch(other.prompts["S1.1"][0], /The last run stopped/);
  const next = await answered(dir, {}, { maxSlices: 1, commitSlices: true });
  assert.match(next.prompts["S1.2"][0], toldVat);
  put(dir, { "docs/roadmap.md": twoSlices.replace("large | todo", "large | done") });
  commit(dir);
  const later = await answered(dir, {}, { maxSlices: 1, commitSlices: true });
  assert.doesNotMatch(later.prompts["S1.2"][0], /The last run stopped/, "it was built, so the question is settled");
});

test("a question is repeated when the first session died before it could read it", async () => {
  for (const mode of [{}, { parallel: 2 }]) {
    const dir = twoSliceApp();
    await answered(dir, { "S1.1": vat });
    commit(dir);
    const { prompts } = await answered(dir, { "S1.1": [{ error: "API overloaded" }, vat] }, { maxRetries: 1, maxSlices: 1, ...mode });
    assert.match(prompts["S1.1"][1], toldVat, JSON.stringify(mode));
  }
});

test("a parallel slice whose review failed keeps its work on a branch", async () => {
  for (const [verdicts, outcome] of [[[crash, crash], "blocked"], [[{ error: "error_max_budget_usd" }], "budget_reached"]]) {
    const { res } = await reviewed(verdicts, { parallel: 2 });
    assert.equal(res.outcome, outcome);
    const branch = res.reason.match(/on branch (forge-worker\/S1\.1-[\w-]+)/)?.[1];
    assert.ok(branch, res.reason);
    assert.equal(git(res.worktreeDir, "show", `${branch}:a.js`), "1");
    assert.ok(handoff(res.worktreeDir).includes(branch));
  }
});

test("a handoff that cannot be written does not lose the result of the run", async (t) => {
  const dir = twoSliceApp("# Handoff\n\nState: idle\n");
  const file = path.join(dir, ".claude/HANDOFF.md");
  fs.chmodSync(file, 0o444);
  t.after(() => fs.chmodSync(file, 0o644));
  const { res } = await answered(dir, {}, { worktree: true });
  assert.equal(res.outcome, "milestone_demo");
  assert.ok(fs.existsSync(res.logFile));
  assert.ok(res.warnings.some((w) => /HANDOFF\.md could not be written/.test(w)), JSON.stringify(res.warnings));
});

test("a published handoff does not make a fresh clone too dirty for the next run", async () => {
  const dir = twoSliceApp();
  fs.writeFileSync(path.join(dir, ".git/info/exclude"), "");
  await answered(dir, {}, { worktree: true });
  assert.match(git(dir, "status", "--porcelain", "-uall"), /HANDOFF\.md/);
  const { res } = await answered(dir, {}, { maxSlices: 1 });
  assert.equal(res.outcome, "max_slices_reached");
});
