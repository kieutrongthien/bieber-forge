// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runFactoryLoop } from "../scripts/factory-loop.mjs";
import { removeLoopWorktree } from "../scripts/worktree-lib.mjs";
import { holdoutDir, locate } from "../templates/hooks/forge-common.mjs";
import { apply, commit, git, project, put, temp } from "./helpers.mjs";

const ROADMAP = `# Delivery Roadmap: App
Status: approved 2026-12-28

## Milestones

### M1 — Core MVP

| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | Basic cart | REQ-01 | medium | todo | Adds item |
| S1.2 | Discount | REQ-02 | small | todo | Applies coupon |
`;

const markDone = (dir, sliceId) => {
  const file = path.join(dir, "docs/roadmap.md");
  fs.writeFileSync(
    file,
    fs.readFileSync(file, "utf8").replace(
      new RegExp(`(\\|\\s*${sliceId.replace(".", "\\.")}\\s*\\|[^\\n]*\\|\\s*)(?:todo|in_progress)(\\s*\\|)`),
      "$1done$2",
    ),
  );
};

test("factory-loop --worktree isolates execution, copies safe .worktreeinclude, shares external holdout, and commits each slice", async () => {
  const holdoutHome = temp("wt-holdout");
  const dir = project({
    "a.js": "export const v = 1;\n",
    "docs/roadmap.md": ROADMAP,
    ".gitignore": ".env.test\n",
    ".worktreeinclude": ".env.test\n../escape.txt\n.git/config\n",
  });
  put(dir, { ".env.test": "TEST_MODE=1\n" });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "external");
  commit(dir);
  const headBefore = git(dir, "rev-parse", "HEAD").trim();

  // Author an external holdout outside the repo; it MUST resolve identically inside the worktree!
  const prev = process.env.BIEBER_FORGE_HOLDOUT_HOME;
  process.env.BIEBER_FORGE_HOLDOUT_HOME = holdoutHome;
  const hDir = holdoutDir(dir, locate(dir), { holdout: { mode: "external" } });
  if (prev === undefined) delete process.env.BIEBER_FORGE_HOLDOUT_HOME; else process.env.BIEBER_FORGE_HOLDOUT_HOME = prev;
  put(hDir, {
    "manifest.json": JSON.stringify({
      version: 1,
      scenarios: [{ id: "H-WT", req: "REQ-01", slice: "S1.1", milestone: "M1", command: 'node -e "import(\'node:fs\').then(f=>process.exit(f.existsSync(\'cart.js\')?0:1))"', symptomOnFail: "cart.js missing" }],
    }),
  });

  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    worktree: true,
    env: { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome },
    runner: {
      runSlice: ({ dir: wtDir, slice }) => {
        assert.notEqual(path.resolve(wtDir), path.resolve(dir), "slice must run inside isolated worktree");
        assert.ok(fs.existsSync(path.join(wtDir, ".env.test")), ".worktreeinclude must copy .env.test");
        put(wtDir, { [slice.id === "S1.1" ? "cart.js" : "discount.js"]: `export const id = "${slice.id}";\n` });
        markDone(wtDir, slice.id);
        return { usd: 0.2, seconds: 2, error: null };
      },
    },
  });

  try {
    assert.equal(res.outcome, "milestone_demo");
    assert.ok(res.worktreeDir && fs.existsSync(res.worktreeDir));
    assert.ok(res.worktreeBranch?.startsWith("forge/"));
    assert.ok(res.skippedUnsafeInclude?.includes("../escape.txt"), "must skip traversal entry in .worktreeinclude");
    assert.ok(res.skippedUnsafeInclude?.includes(".git/config"), "must skip .git entry in .worktreeinclude");

    // Caller's original checkout must be 100% untouched!
    assert.equal(git(dir, "rev-parse", "HEAD").trim(), headBefore, "original repo HEAD must stay untouched");
    assert.equal(fs.existsSync(path.join(dir, "cart.js")), false, "original working tree must stay untouched");

    // Worktree branch must contain 2 clean slice commits without Co-Authored-By.
    const log = git(res.worktreeDir, "log", `${headBefore}..HEAD`, "--format=%s%n%b");
    assert.match(log, /feat\(S1\.1\):/);
    assert.match(log, /feat\(S1\.2\):/);
    assert.doesNotMatch(log, /Co-Authored-By/i);
  } finally {
    if (res.worktreeDir) removeLoopWorktree(dir, res.worktreeDir);
  }
});

test("factory-loop --worktree --rollback-on-fail preserves Slice 1 commit and rolls back broken Slice 2 edits", async () => {
  const dir = project({ "a.js": "export const v = 1;\n", "docs/roadmap.md": ROADMAP });
  apply(dir, "--mode", "shared", "--check", "node -e \"import('node:fs').then(f=>process.exit(f.existsSync('BROKEN')?1:0))\"", "--holdout", "off");
  commit(dir);

  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxRetries: 0,
    worktree: true,
    rollbackOnFail: true,
    runner: {
      runSlice: ({ dir: wtDir, slice }) => {
        if (slice.id === "S1.1") {
          put(wtDir, { "cart.js": "export const ok = true;\n" });
          markDone(wtDir, "S1.1");
        } else {
          put(wtDir, { BROKEN: "oops\n", "a.js": "corrupted\n" });
          markDone(wtDir, "S1.2");
        }
        return { usd: 0.1, seconds: 1, error: null };
      },
    },
  });

  try {
    assert.equal(res.outcome, "blocked");
    assert.equal(fs.existsSync(path.join(res.worktreeDir, "cart.js")), true, "Slice 1 commit must stay preserved");
    assert.equal(fs.existsSync(path.join(res.worktreeDir, "BROKEN")), false, "broken Slice 2 untracked file must be rolled back");
    assert.equal(fs.readFileSync(path.join(res.worktreeDir, "a.js"), "utf8").trim(), "export const v = 1;", "broken Slice 2 edit must be rolled back");
  } finally {
    if (res.worktreeDir) removeLoopWorktree(dir, res.worktreeDir);
  }
});

test("worktree review regressions: personal mode --worktree, non-ignored secret not committed, .GIT uppercase blocked, rollback-on-fail guard (C5, C6, I1)", async () => {
  // C6: --rollback-on-fail without --worktree and without --commit-slices must reject upfront.
  const noWt = project({ "a.js": "1\n", "docs/roadmap.md": ROADMAP });
  apply(noWt, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(noWt);
  await assert.rejects(
    () => runFactoryLoop({ dir: noWt, milestone: "M1", rollbackOnFail: true, runner: {} }),
    /rollback-on-fail.*worktree|commit-slices/i,
  );

  // C5: personal mode --worktree must carry excluded .claude/roadmap.md & forge.local.json into worktree and succeed.
  const personal = project({ "a.js": "export const v = 1;\n" });
  apply(personal, "--mode", "personal", "--check", "node -e 0", "--holdout", "off");
  put(personal, { ".claude/roadmap.md": ROADMAP });
  const rPers = await runFactoryLoop({
    dir: personal,
    milestone: "M1",
    maxSlices: 1,
    worktree: true,
    runner: {
      runSlice: ({ dir: wtDir, slice }) => {
        const f = path.join(wtDir, ".claude/roadmap.md");
        fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("| todo |", "| done |"));
        put(wtDir, { "p.js": "export const p = 1;\n" });
        return { usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  try {
    assert.equal(rPers.outcome, "max_slices_reached", `personal --worktree failed: ${rPers.reason}`);
  } finally {
    if (rPers.worktreeDir) removeLoopWorktree(personal, rPers.worktreeDir);
  }

  // I1: Unignored file listed in .worktreeinclude MUST NOT be copied & committed, and .GIT/config (uppercase) MUST be skipped.
  const incDir = project({
    "a.js": "1\n",
    "docs/roadmap.md": ROADMAP,
    ".gitignore": ".env.ignored\n",
    ".worktreeinclude": ".env.ignored\nunignored-secret.txt\n.GIT/config\n",
  });
  put(incDir, { ".env.ignored": "OK=1\n" });
  apply(incDir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(incDir);
  put(incDir, { "unignored-secret.txt": "TOP_SECRET=1\n" });
  const rInc = await runFactoryLoop({
    dir: incDir,
    milestone: "M1",
    maxSlices: 1,
    worktree: true,
    runner: {
      runSlice: ({ dir: wtDir, slice }) => {
        put(wtDir, { "ok.js": "1\n" });
        markDone(wtDir, slice.id);
        return { usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  try {
    assert.equal(rInc.outcome, "max_slices_reached");
    assert.ok(rInc.skippedUnsafeInclude.includes(".GIT/config"), "case-insensitive .GIT must be blocked");
    assert.equal(fs.existsSync(path.join(rInc.worktreeDir, "unignored-secret.txt")), false, "unignored file must NOT be copied into worktree and committed");
  } finally {
    if (rInc.worktreeDir) removeLoopWorktree(incDir, rInc.worktreeDir);
  }
});

test("worktree double-check regressions: personal settings.local.json + living docs preserved, orphan worktree cleaned up on stale HEAD draft (C2, I8)", async () => {
  // C2: Personal mode --worktree must carry .claude/settings.local.json (deny rules + hooks) and living docs into the worktree.
  const personal = project({ "a.js": "export const v = 1;\n" });
  apply(personal, "--mode", "personal", "--check", "node -e 0", "--holdout", "off");
  put(personal, {
    ".claude/roadmap.md": ROADMAP,
    ".claude/project-brief.md": "# Brief\nStatus: confirmed\n",
    ".claude/architecture.md": "# Arch\n",
    "AGENTS.override.md": "# Override\n",
  });
  let sawSettings = false;
  let sawBrief = false;
  let sawOverride = false;
  const rPers = await runFactoryLoop({
    dir: personal,
    milestone: "M1",
    maxSlices: 1,
    worktree: true,
    runner: {
      runSlice: ({ dir: wtDir }) => {
        sawSettings = fs.existsSync(path.join(wtDir, ".claude/settings.local.json"));
        sawBrief = fs.existsSync(path.join(wtDir, ".claude/project-brief.md"));
        sawOverride = fs.existsSync(path.join(wtDir, "AGENTS.override.md"));
        const f = path.join(wtDir, ".claude/roadmap.md");
        fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("| todo |", "| done |"));
        put(wtDir, { "p.js": "export const p = 1;\n" });
        return { usd: 0.1, seconds: 1, error: null };
      },
    },
  });
  try {
    assert.equal(sawSettings, true, "personal --worktree MUST copy .claude/settings.local.json (deny rules + hooks)");
    assert.equal(sawBrief, true, "personal --worktree MUST copy personal living docs");
    assert.equal(sawOverride, true, "personal --worktree MUST copy AGENTS.override.md");
  } finally {
    if (rPers.worktreeDir) removeLoopWorktree(personal, rPers.worktreeDir);
  }

  // I8: --worktree --allow-dirty with approved working-tree roadmap but draft HEAD roadmap must reject AND clean up orphan worktree/branch.
  const stale = project({ "a.js": "1\n", "docs/roadmap.md": ROADMAP.replace("Status: approved 2026-12-28", "Status: draft") });
  apply(stale, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(stale);
  put(stale, { "docs/roadmap.md": ROADMAP }); // uncommitted approved roadmap, HEAD is still draft
  const wtListBefore = git(stale, "worktree", "list", "--porcelain");
  const branchListBefore = git(stale, "branch", "--list");
  await assert.rejects(
    () => runFactoryLoop({ dir: stale, milestone: "M1", worktree: true, allowDirty: true, runner: {} }),
    /Worktree.*draft/i,
  );
  assert.equal(git(stale, "worktree", "list", "--porcelain"), wtListBefore, "orphan worktree must be removed on validation error");
  assert.equal(git(stale, "branch", "--list"), branchListBefore, "orphan branch must be deleted on validation error");
});
