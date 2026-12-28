// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { apply, commit, git, guarded, project, put, run } from "./helpers.mjs";

const hook = (dir, args = [], opts = {}) =>
  run(dir, path.join(dir, ".claude/hooks/forge-handoff.mjs"), args, opts);

const snapshotFile = (dir) => {
  const forgeDir = path.join(dir, ".git", "forge");
  if (!fs.existsSync(forgeDir)) return null;
  const match = fs.readdirSync(forgeDir).find((f) => f.endsWith(".handoff.json"));
  return match ? path.join(forgeDir, match) : null;
};

test("forge-handoff --precompact writes mechanical snapshot outside repo and marks stale when code changed after HANDOFF.md", () => {
  const s = guarded();
  const handoff = path.join(s.dir, ".claude/HANDOFF.md");
  put(s.dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: active\nMilestone: M1\nSlice: S1.2\n\n## Exact Next Step\n\n- Wire adapter\n" });
  const past = new Date(Date.now() - 20_000);
  fs.utimesSync(handoff, past, past);
  put(s.dir, { "a.js": "2\n" });

  const r = hook(s.dir, ["--precompact"], { input: JSON.stringify({ session_id: "s1", cwd: s.dir }) });
  assert.equal(r.code, 0, r.err);
  assert.equal(git(s.dir, "status", "--porcelain").trim(), "M a.js");
  const snapPath = snapshotFile(s.dir);
  assert.ok(snapPath, "snapshot should be written under .git/forge/");
  const snap = JSON.parse(fs.readFileSync(snapPath, "utf8"));
  assert.equal(snap.branch, "main");
  assert.equal(snap.stale, true);
  assert.ok(snap.dirty.some((line) => line.includes("a.js")));
  assert.ok(snap.changedSinceHandoff.includes("a.js"));
});

test("forge-handoff --precompact marks stale: false when HANDOFF.md is newer than code changes", () => {
  const s = guarded();
  put(s.dir, { "a.js": "2\n" });
  const past = new Date(Date.now() - 20_000);
  fs.utimesSync(path.join(s.dir, "a.js"), past, past);
  put(s.dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: active\nSlice: S1.2\n" });

  const r = hook(s.dir, ["--precompact"], { input: JSON.stringify({ session_id: "s1", cwd: s.dir }) });
  assert.equal(r.code, 0, r.err);
  const snap = JSON.parse(fs.readFileSync(snapshotFile(s.dir), "utf8"));
  assert.equal(snap.stale, false);
  assert.deepEqual(snap.changedSinceHandoff, []);
});

test("forge-handoff --status prints Markdown summary and --status --json prints structured JSON", () => {
  const s = guarded();
  put(s.dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: active\nMilestone: M1 - MVP\nSlice: S1.1 - Setup\n\n## Exact Next Step\n\n- Add router\n" });

  const md = hook(s.dir, ["--status"]);
  assert.equal(md.code, 0, md.err);
  assert.match(md.out, /S1\.1/);
  assert.match(md.out, /Add router/);

  const j = hook(s.dir, ["--status", "--json"]);
  assert.equal(j.code, 0, j.err);
  const data = j.json();
  assert.equal(data.state, "active");
  assert.equal(data.slice, "S1.1 - Setup");
  assert.equal(data.branch, "main");
  assert.equal(typeof data.stale, "boolean");
  assert.ok(Array.isArray(data.dirty));
});

test("forge-handoff survives non-git folder, missing HANDOFF.md, and malformed stdin with exit 0", () => {
  const dir = project({ "a.js": "1\n" }, { repo: false });
  apply(dir, "--mode", "shared", "--check", "true");
  const r1 = hook(dir, ["--precompact"], { input: "{broken" });
  assert.equal(r1.code, 0, r1.err);
  const r2 = hook(dir, ["--status", "--json"], { input: "{broken" });
  assert.equal(r2.code, 0, r2.err);
  assert.equal(r2.json().state, "none");
});

test("forge-handoff reports check as unchecked after code edits, detects newer commits as stale, handles Vietnamese filenames, and stays clean when idle", () => {
  const s = guarded();
  s.start();
  put(s.dir, { "a.js": "changed\n" });
  assert.equal(s.stop().code, 0);
  put(s.dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: active\nSlice: S1.1\n" });
  assert.equal(hook(s.dir, ["--status", "--json"]).json().check, "pass");

  // Editing code without re-running check must report unchecked, not pass.
  put(s.dir, { "thử.js": "1\n" });
  const past = new Date(Date.now() - 20_000);
  fs.utimesSync(path.join(s.dir, "thử.js"), past, past);
  const afterEdit = hook(s.dir, ["--status", "--json"]).json();
  assert.equal(afterEdit.check, "unchecked");
  // Vietnamese filename older than HANDOFF.md must NOT false-positive as stale.
  assert.equal(afterEdit.stale, false);

  // Committing newer work while HANDOFF.md is older must mark stale: true.
  const older = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(s.dir, ".claude/HANDOFF.md"), older, older);
  commit(s.dir);
  const afterCommit = hook(s.dir, ["--status", "--json"]).json();
  assert.equal(afterCommit.stale, true);

  // State: idle must never report stale.
  put(s.dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: idle\nSlice: none\n" });
  fs.utimesSync(path.join(s.dir, ".claude/HANDOFF.md"), older, older);
  assert.equal(hook(s.dir, ["--status", "--json"]).json().stale, false);
});

test("forge-handoff handles detached HEAD, subdirectory --status, monorepo sibling commits, disabled check, and v0.3 forge-common without snapshotStore", () => {
  const repo = project({ "app-a/a.js": "1\n", "app-b/b.js": "1\n" });
  const appA = path.join(repo, "app-a");
  const appB = path.join(repo, "app-b");
  apply(appA, "--mode", "shared", "--check", "none");
  put(appA, { "src/sub.js": "1\n" });
  git(repo, "add", "-A");
  spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "app-a init"], {
    cwd: repo,
    env: { ...process.env, GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" },
  });
  put(appA, { ".claude/HANDOFF.md": "# Handoff\n\nState: active\nSlice: S1.1\n" });
  const mid = new Date("2026-06-01T00:00:00Z");
  fs.utimesSync(path.join(appA, ".claude/HANDOFF.md"), mid, mid);

  // Sibling commit in app-b (at current time, newer than HANDOFF.md) must NOT mark app-a stale!
  put(appB, { "b.js": "2\n" });
  commit(repo);
  const subRun = run(path.join(appA, "src"), path.join(appA, ".claude/hooks/forge-handoff.mjs"), ["--status", "--json"], {
    env: { CLAUDE_PROJECT_DIR: "" },
  });
  assert.equal(subRun.code, 0, subRun.err);
  const subData = subRun.json();
  assert.equal(subData.state, "active", "--status from subdirectory must infer project root from .claude/hooks/");
  assert.equal(subData.stale, false, "sibling monorepo commit must not mark app-a stale");
  assert.equal(subData.check, "disabled");

  // Detached HEAD must print "detached", not "no-git".
  const sha = git(repo, "rev-parse", "HEAD").trim();
  git(repo, "checkout", "-q", sha);
  const detMd = hook(appA, ["--status"]);
  assert.match(detMd.out, /Git: detached/);
  assert.doesNotMatch(detMd.out, /no-git/);

  // Simulated v0.3 forge-common.mjs without snapshotStore export must NOT crash ESM linking AND must write snapshot!
  const v03 = fs.readFileSync(path.join(appA, ".claude/hooks/forge-common.mjs"), "utf8").replace(/export const snapshotStore[\s\S]*$/, "");
  fs.writeFileSync(path.join(appA, ".claude/hooks/forge-common.mjs"), v03);
  fs.rmSync(path.join(repo, ".git", "forge"), { recursive: true, force: true });
  const compat = hook(appA, ["--precompact"], { input: JSON.stringify({ cwd: appA }) });
  assert.equal(compat.code, 0, compat.err);
  assert.ok(snapshotFile(repo), "v0.3 fallback must still write .handoff.json");

  // Secondary git worktree with CLAUDE_PROJECT_DIR pinned to main worktree must report feature worktree's branch & handoff!
  const wt = path.join(path.dirname(repo), "wt-feat");
  git(repo, "checkout", "-q", "main");
  git(repo, "worktree", "add", "-q", "-b", "feat/x", wt);
  put(path.join(wt, "app-a"), { ".claude/HANDOFF.md": "# Handoff\n\nState: active\nSlice: FEAT-SLICE\n" });
  const wtRun = run(path.join(wt, "app-a"), path.join(wt, "app-a/.claude/hooks/forge-handoff.mjs"), ["--status", "--json"], {
    env: { CLAUDE_PROJECT_DIR: appA },
  });
  assert.equal(wtRun.code, 0, wtRun.err);
  assert.equal(wtRun.json().branch, "feat/x");
  assert.equal(wtRun.json().slice, "FEAT-SLICE");
});
