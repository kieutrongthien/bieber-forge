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
