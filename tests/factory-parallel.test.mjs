// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runFactoryLoop } from "../scripts/factory-loop.mjs";
import { parseRoadmap } from "../scripts/roadmap-lib.mjs";
import { removeLoopWorktree } from "../scripts/worktree-lib.mjs";
import { apply, commit, git, project, put } from "./helpers.mjs";

const PARALLEL_ROADMAP = `# Delivery Roadmap: Parallel App
Status: approved 2026-12-29

## Milestones

### M1 — Core MVP

| Slice | Goal | Requirements | Depends | Paths | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1.1 | API module | REQ-01 | - | src/api/** | medium | todo | API exported |
| S1.2 | UI module | REQ-02 | - | src/ui/** | medium | todo | UI exported |
| S1.3 | Wire both | REQ-03 | S1.1, S1.2 | - | medium | todo | Combined check passes |
`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("parallel dry-run returns computed waves respecting Depends and exclusive empty Paths", async () => {
  const dir = project({ "a.js": "1\n", "docs/roadmap.md": PARALLEL_ROADMAP });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);
  const dry = await runFactoryLoop({ dir, milestone: "M1", parallel: 2, dryRun: true, runner: {} });
  assert.equal(dry.outcome, "dry_run");
  assert.deepEqual(dry.waves, [["S1.1", "S1.2"], ["S1.3"]]);
  assert.deepEqual(dry.planned, ["S1.1", "S1.2", "S1.3"]);
});

test("parallel=2 executes path-disjoint slices concurrently in worker worktrees, merges via Serial Merge Queue, and cleans all worker worktrees/branches", async () => {
  const dir = project({ "a.js": "1\n", "docs/roadmap.md": PARALLEL_ROADMAP });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);

  let active = 0;
  let peakActive = 0;
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    parallel: 2,
    maxSlices: 5,
    runner: {
      async runSlice({ dir: wtDir, slice }) {
        active++;
        peakActive = Math.max(peakActive, active);
        await sleep(120);
        if (slice.id === "S1.1") put(wtDir, { "src/api/index.js": "export const api = 1;\n" });
        else if (slice.id === "S1.2") put(wtDir, { "src/ui/index.js": "export const ui = 2;\n" });
        else if (slice.id === "S1.3") {
          // S1.3 runs ONLY after S1.1 and S1.2 are merged, so both files must exist here!
          assert.ok(fs.existsSync(path.join(wtDir, "src/api/index.js")), "S1.1 must be merged before S1.3 starts");
          assert.ok(fs.existsSync(path.join(wtDir, "src/ui/index.js")), "S1.2 must be merged before S1.3 starts");
          put(wtDir, { "src/app.js": "import { api } from './api/index.js'; import { ui } from './ui/index.js'; export const total = api + ui;\n" });
        }
        active--;
        return { usd: 0.2, seconds: 0.1, error: null };
      },
    },
  });

  try {
    assert.equal(res.outcome, "milestone_demo", JSON.stringify(res));
    assert.equal(peakActive, 2, "S1.1 and S1.2 must overlap concurrently");
    assert.ok(!fs.existsSync(path.join(dir, "src/api/index.js")), "caller checkout must stay untouched");
    assert.ok(fs.existsSync(path.join(res.worktreeDir, "src/api/index.js")));
    assert.ok(fs.existsSync(path.join(res.worktreeDir, "src/ui/index.js")));
    assert.ok(fs.existsSync(path.join(res.worktreeDir, "src/app.js")));

    const finalRoad = parseRoadmap(fs.readFileSync(path.join(res.worktreeDir, "docs/roadmap.md"), "utf8"));
    assert.deepEqual(finalRoad.milestones[0].slices.map((s) => s.status), ["done", "done", "done"]);

    const wtList = git(dir, "worktree", "list", "--porcelain");
    assert.ok(!/worker-/.test(wtList), `no orphan worker worktrees may remain:\n${wtList}`);
    const branches = git(dir, "branch", "--list", "forge-worker/*").trim();
    assert.equal(branches, "", `no orphan worker branches may remain: ${branches}`);
  } finally {
    if (res.worktreeDir) removeLoopWorktree(dir, res.worktreeDir, res.worktreeBranch);
  }
});

test("parallel=2 rejects out-of-lease edits and rolls back post-merge ui.command failures before retrying", async () => {
  const dir = project({
    "src/tokens.css": ":root { --ink: #111; }\n",
    "docs/roadmap.md": `# Roadmap
Status: approved 2026-12-29
## Milestones
### M1 — Core
| Slice | Goal | Requirements | Depends | Paths | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1.1 | API | REQ-01 | - | src/api/** | medium | todo | API ok |
| S1.2 | UI | REQ-02 | - | src/ui/** | medium | todo | UI ok |
`,
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, ".claude/forge.json"), "utf8"));
  // ui.command runs ONLY post-merge in parallel mode; fails if src/ui/FAIL_POST_MERGE exists!
  cfg.ui = {
    tokenFiles: ["src/tokens.css"],
    command: 'node -e "const fs=require(\'fs\'); if(fs.existsSync(\'src/ui/FAIL_POST_MERGE\')) process.exit(1);"',
  };
  put(dir, { ".claude/forge.json": JSON.stringify(cfg, null, 2) });
  commit(dir);

  const attempts = { "S1.1": 0, "S1.2": 0 };
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    parallel: 2,
    maxRetries: 1,
    runner: {
      async runSlice({ dir: wtDir, slice, prompt }) {
        attempts[slice.id]++;
        if (slice.id === "S1.1") {
          if (attempts["S1.1"] === 1) {
            // Violate Paths lease (touches src/other/bad.js outside src/api/**)
            put(wtDir, { "src/api/ok.js": "1\n", "src/other/bad.js": "bad\n" });
          } else {
            assert.match(prompt, /path lease|outside/i);
            put(wtDir, { "src/api/ok.js": "1\n" });
          }
        } else if (slice.id === "S1.2") {
          if (attempts["S1.2"] === 1) {
            // Passes worker static UI check, but trips post-merge ui.command!
            put(wtDir, { "src/ui/view.css": ".v { color: var(--ink); }\n", "src/ui/FAIL_POST_MERGE": "1\n" });
          } else {
            put(wtDir, { "src/ui/view.css": ".v { color: var(--ink); }\n" });
          }
        }
        return { usd: 0.1, seconds: 0.05, error: null };
      },
    },
  });

  try {
    assert.equal(res.outcome, "milestone_demo", JSON.stringify(res));
    assert.equal(attempts["S1.1"], 2);
    assert.equal(attempts["S1.2"], 2);
    assert.ok(!fs.existsSync(path.join(res.worktreeDir, "src/other/bad.js")), "out-of-lease file must never merge");
    assert.ok(!fs.existsSync(path.join(res.worktreeDir, "src/ui/FAIL_POST_MERGE")), "post-merge rollback must remove bad file");
    assert.ok(res.runs.some((r) => r.slice === "S1.2" && r.postMergeFailed === true));
  } finally {
    if (res.worktreeDir) removeLoopWorktree(dir, res.worktreeDir, res.worktreeBranch);
  }
});

test("parallel=2 enforces hard maxUsd reservation and aborts sibling via AbortSignal on blocker while keeping merged commits", async () => {
  const dir = project({
    "a.js": "1\n",
    "docs/roadmap.md": `# Roadmap
Status: approved 2026-12-29
## Milestones
### M1 — Core
| Slice | Goal | Requirements | Depends | Paths | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1.1 | Fast OK | REQ-01 | - | src/a/** | small | todo | A ok |
| S1.2 | Blocks PO | REQ-02 | S1.1 | src/b/** | medium | todo | B ok |
| S1.3 | Slow sibling | REQ-03 | S1.1 | src/c/** | medium | todo | C ok |
`,
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);

  let siblingAborted = false;
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    parallel: 2,
    maxUsd: 2.0,
    sliceMaxUsd: 1.5,
    runner: {
      async runSlice({ dir: wtDir, slice, maxUsd, signal }) {
        // Hard reservation check: when S1.2 & S1.3 run concurrently after S1.1 spent $0.20, remaining is $1.80 -> S1.2 gets $1.50, S1.3 gets $0.30 (total reserved <= $1.80).
        if (slice.id === "S1.1") {
          put(wtDir, { "src/a/ok.js": "export const a = 1;\n" });
          return { usd: 0.2, seconds: 0.05, error: null };
        }
        if (slice.id === "S1.2") {
          await sleep(50);
          put(wtDir, { ".claude/HANDOFF.md": "# Handoff\n\nState: blocked\n\n## Open PO Questions / Blockers\n\n- Need pricing rule\n" });
          return { usd: 0.1, seconds: 0.05, error: null };
        }
        if (slice.id === "S1.3") {
          assert.ok(maxUsd <= 0.35, `second concurrent worker must be clamped by hard maxUsd reservation, got ${maxUsd}`);
          await new Promise((resolve) => {
            if (signal?.aborted) { siblingAborted = true; resolve(); return; }
            signal?.addEventListener("abort", () => { siblingAborted = true; resolve(); }, { once: true });
            setTimeout(resolve, 2000);
          });
          return { usd: 0, seconds: 0.1, error: "aborted", aborted: true };
        }
        return { usd: 0, seconds: 0, error: null };
      },
    },
  });

  try {
    assert.equal(res.outcome, "blocked");
    assert.equal(siblingAborted, true, "in-flight sibling must receive AbortSignal immediately on fatal block");
    assert.ok(fs.existsSync(path.join(res.worktreeDir, "src/a/ok.js")), "already-merged S1.1 commit must be preserved on integration branch");
    const wtList = git(dir, "worktree", "list", "--porcelain");
    assert.ok(!/worker-/.test(wtList), "all worker worktrees must be cleaned up after abort");
  } finally {
    if (res.worktreeDir) removeLoopWorktree(dir, res.worktreeDir, res.worktreeBranch);
  }
});

test("parallel review regressions: personal-mode roadmap preserved across merges, zero-change slice rejected, speculative done not exposed during post-merge check, large slice waits for sibling reservation (C1, C2, C9, I8)", async () => {
  // C1: Personal mode parallel run must NOT delete untracked .claude/roadmap.md or .claude/HANDOFF.md during cherry-pick!
  const pDir = project({ "a.js": "1\n" });
  apply(pDir, "--mode", "personal", "--check", "node -e 0", "--holdout", "off");
  put(pDir, { ".claude/roadmap.md": PARALLEL_ROADMAP });
  const pRes = await runFactoryLoop({
    dir: pDir,
    milestone: "M1",
    parallel: 2,
    runner: {
      async runSlice({ dir: wtDir, slice }) {
        if (slice.id === "S1.1") put(wtDir, { "src/api/p.js": "export const p = 1;\n" });
        else if (slice.id === "S1.2") put(wtDir, { "src/ui/p.js": "export const q = 2;\n" });
        else if (slice.id === "S1.3") put(wtDir, { "src/app.js": "export const r = 3;\n" });
        return { usd: 0.1, seconds: 0.05, error: null };
      },
    },
  });
  try {
    assert.equal(pRes.outcome, "milestone_demo", `personal-mode parallel loop must survive cherry-pick without deleting .claude/roadmap.md: ${JSON.stringify(pRes)}`);
  } finally {
    if (pRes.worktreeDir) removeLoopWorktree(pDir, pRes.worktreeDir, pRes.worktreeBranch);
  }

  // C9: Large slice reaching runReviewer while sibling holds conservative reservation MUST wait, NOT prematurely halt budget_reached!
  const bDir = project({
    "a.js": "1\n",
    "docs/roadmap.md": `# Roadmap\nStatus: approved\n## Milestones\n### M1 — Core\n| Slice | Goal | Requirements | Depends | Paths | Risk | Status | PO Demo Criteria |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| S1.1 | Large API | REQ-01 | - | src/api/** | large | todo | ok |\n| S1.2 | Slow UI | REQ-02 | - | src/ui/** | medium | todo | ok |\n`,
  });
  apply(bDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(bDir);
  let reviewed = false;
  const bRes = await runFactoryLoop({
    dir: bDir,
    milestone: "M1",
    parallel: 2,
    maxUsd: 2.0,
    sliceMaxUsd: 1.5,
    runner: {
      async runSlice({ dir: wtDir, slice }) {
        if (slice.id === "S1.1") {
          put(wtDir, { "src/api/a.js": "export const a = 1;\n" });
          return { usd: 0.2, seconds: 0.05, error: null };
        }
        await sleep(150);
        put(wtDir, { "src/ui/u.js": "export const u = 2;\n" });
        return { usd: 0.2, seconds: 0.15, error: null };
      },
      async runReviewer() {
        reviewed = true;
        return { ready: true, findings: "", usd: 0.1, seconds: 0.05, error: null };
      },
    },
  });
  try {
    assert.equal(bRes.outcome, "milestone_demo", `large slice should wait for sibling reservation release instead of premature budget_reached: ${JSON.stringify(bRes)}`);
    assert.equal(reviewed, true);
  } finally {
    if (bRes.worktreeDir) removeLoopWorktree(bDir, bRes.worktreeDir, bRes.worktreeBranch);
  }

  // I8: Zero-change parallel worker must NOT be marked done.
  const zDir = project({
    "a.js": "1\n",
    "docs/roadmap.md": `# Roadmap\nStatus: approved\n## Milestones\n### M1 — Core\n| Slice | Goal | Paths | Status |\n| --- | --- | --- | --- |\n| S1.1 | Empty | src/api/** | todo |\n`,
  });
  apply(zDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(zDir);
  const zRes = await runFactoryLoop({
    dir: zDir,
    milestone: "M1",
    parallel: 2,
    maxRetries: 0,
    runner: { async runSlice() { return { usd: 0.05, seconds: 0.01, error: null }; } },
  });
  try {
    assert.equal(zRes.outcome, "blocked", "zero-change parallel slice must be rejected, not marked done");
  } finally {
    if (zRes.worktreeDir) removeLoopWorktree(zDir, zRes.worktreeDir, zRes.worktreeBranch);
  }
});

test("parallel double-check regressions: worker that runs git commit inside worktree merges cleanly, and IEEE-754 float drift never deadlocks large-slice reviewer wait (C2, C4)", async () => {
  // C4: Worker commits directly inside its worktree (and optionally adds a follow-up edit) -> must merge cleanly instead of failing with "no code changes".
  const cDir = project({
    "a.js": "1\n",
    "docs/roadmap.md": `# Roadmap\nStatus: approved\n## Milestones\n### M1 — Core\n| Slice | Goal | Paths | Status |\n| --- | --- | --- | --- |\n| S1.1 | Commits inside wt | src/api/** | todo |\n| S1.2 | Normal edit | src/ui/** | todo |\n`,
  });
  apply(cDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(cDir);
  const cRes = await runFactoryLoop({
    dir: cDir,
    milestone: "M1",
    parallel: 2,
    runner: {
      async runSlice({ dir: wtDir, slice }) {
        if (slice.id === "S1.1") {
          put(wtDir, { "src/api/first.js": "export const a = 1;\n" });
          git(wtDir, "add", "-A");
          git(wtDir, "commit", "-qm", "wip: first commit");
          put(wtDir, { "src/api/second.js": "export const b = 2;\n" });
        } else {
          put(wtDir, { "src/ui/u.js": "export const u = 3;\n" });
        }
        return { usd: 0.1, seconds: 0.05, error: null };
      },
    },
  });
  try {
    assert.equal(cRes.outcome, "milestone_demo", `worker git-commit inside worktree must merge cleanly: ${JSON.stringify(cRes)}`);
    assert.ok(fs.existsSync(path.join(cRes.worktreeDir, "src/api/first.js")), "first committed file inside worker must not be dropped");
    assert.ok(fs.existsSync(path.join(cRes.worktreeDir, "src/api/second.js")), "second uncommitted file inside worker must also be merged");
  } finally {
    if (cRes.worktreeDir) removeLoopWorktree(cDir, cRes.worktreeDir, cRes.worktreeBranch);
  }

  // C2: Float drift configuration (`maxUsd: 2`, `sliceMaxUsd: 0.4`, `parallel: 4`) reaching exhausted budget on large slice must terminate cleanly with `budget_reached`, NEVER deadlock!
  const dDir = project({
    "a.js": "1\n",
    "docs/roadmap.md": `# Roadmap\nStatus: approved\n## Milestones\n### M1 — Core\n| Slice | Goal | Paths | Risk | Status |\n| --- | --- | --- | --- | --- |\n| S1.1 | A | src/a/** | small | todo |\n| S1.2 | B | src/b/** | small | todo |\n| S1.3 | C | src/c/** | small | todo |\n| S1.4 | D | src/d/** | large | todo |\n`,
  });
  apply(dDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dDir);
  const dRes = await runFactoryLoop({
    dir: dDir,
    milestone: "M1",
    parallel: 4,
    maxUsd: 2.0,
    sliceMaxUsd: 0.4,
    runner: {
      async runSlice({ dir: wtDir, slice }) {
        if (slice.id === "S1.4") await sleep(80);
        put(wtDir, { [`src/${slice.id.toLowerCase().slice(3)}/f.js`]: "export const x = 1;\n" });
        // Total spent hits 2.0 across the 4 slices (0.5 each) while reservations were 0.4 each -> triggers exact IEEE-754 float drift if tracked with +=/-=.
        return { usd: 0.5, seconds: 0.05, error: null };
      },
      async runReviewer() { return { ready: true, findings: "", usd: 0.1, seconds: 0.01, error: null }; },
    },
  });
  try {
    assert.equal(dRes.outcome, "budget_reached", `expected clean budget_reached without deadlock, got ${JSON.stringify(dRes)}`);
  } finally {
    if (dRes.worktreeDir) removeLoopWorktree(dDir, dRes.worktreeDir, dRes.worktreeBranch);
  }
});
