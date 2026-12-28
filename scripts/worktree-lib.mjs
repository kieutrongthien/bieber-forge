// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Isolated git worktree management, safe .worktreeinclude copying, and transactional slice commits
// for scripts/factory-loop.mjs. Zero dependencies.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { git, readText } from "./lib.mjs";

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const PROTECTED_BRANCHES = new Set(["main", "master"]);

function isSafeIncludeEntry(raw) {
  const norm = raw.replace(/\\/g, "/").trim();
  if (!norm || norm.startsWith("/") || /^[A-Za-z]:/.test(norm)) return false;
  const parts = norm.split("/");
  if (parts.some((p) => p === ".." || p === ".git")) return false;
  return true;
}

function globToRegex(pattern) {
  const body = pattern
    .replace(/^\.\/+/, "")
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\/|\*\*|\*|\?/g, (m) => ({ "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*", "?": "[^/]" })[m]);
  return new RegExp(pattern.includes("/") ? `^${body}$` : `(?:^|/)${body}$`);
}

function copyWorktreeIncludes(srcRoot, dstRoot) {
  const includeText = readText(path.join(srcRoot, ".worktreeinclude"));
  const copiedFiles = [];
  const skippedUnsafe = [];
  if (!includeText) return { copiedFiles, skippedUnsafe };

  const entries = includeText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  const safePatterns = [];
  for (const entry of entries) {
    if (!isSafeIncludeEntry(entry)) skippedUnsafe.push(entry);
    else safePatterns.push(entry.replace(/\\/g, "/").replace(/^\.\/+/, ""));
  }
  if (!safePatterns.length) return { copiedFiles, skippedUnsafe };

  const realSrc = real(srcRoot);
  const candidates = new Set();
  // Collect explicit literal paths plus git-ignored files in srcRoot.
  for (const p of safePatterns) {
    if (!/[*?[\]]/.test(p) && fs.existsSync(path.join(srcRoot, p))) candidates.add(p);
  }
  const ignoredOut = git(srcRoot, "ls-files", "-o", "-i", "--exclude-standard", "-z");
  if (ignoredOut) {
    for (const f of ignoredOut.split("\0").filter(Boolean)) candidates.add(f.replace(/\\/g, "/"));
  }

  const regexes = safePatterns.map(globToRegex);
  for (const rel of candidates) {
    if (!regexes.some((re) => re.test(rel))) continue;
    const srcFile = path.resolve(srcRoot, rel);
    const realFile = real(srcFile);
    const checkRel = path.relative(realSrc, realFile);
    if (!checkRel || checkRel.startsWith("..") || path.isAbsolute(checkRel) || checkRel.split(path.sep).includes(".git")) {
      skippedUnsafe.push(rel);
      continue;
    }
    let st;
    try { st = fs.statSync(srcFile); } catch { continue; }
    if (!st.isFile()) continue;
    const dstFile = path.join(dstRoot, rel);
    fs.mkdirSync(path.dirname(dstFile), { recursive: true });
    fs.copyFileSync(srcFile, dstFile);
    copiedFiles.push(rel);
  }
  return { copiedFiles, skippedUnsafe };
}

/** Creates an isolated git worktree under `<gitCommonDir>/forge/worktrees/` on a new local branch. */
export function createLoopWorktree(repoDir, { milestone = "loop", branch = null } = {}) {
  const root = path.resolve(repoDir);
  const commonRaw = git(root, "rev-parse", "--git-common-dir");
  if (!commonRaw) throw new Error("--worktree requires a git repository.");
  const commonDir = path.resolve(root, commonRaw);
  const prefix = (git(root, "rev-parse", "--show-prefix") ?? "").replace(/\/$/, "");

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const safeMilestone = String(milestone || "loop").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "loop";
  const targetBranch = branch || `forge/${safeMilestone}-${stamp}`;
  if (PROTECTED_BRANCHES.has(targetBranch.toLowerCase())) {
    throw new Error(`--worktree-branch cannot target protected branch "${targetBranch}".`);
  }

  const wtRoot = path.join(commonDir, "forge", "worktrees", `${safeMilestone}-${stamp}`);
  fs.mkdirSync(path.dirname(wtRoot), { recursive: true });
  const r = spawnSync("git", ["worktree", "add", "-b", targetBranch, wtRoot, "HEAD"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (r.status !== 0) {
    throw new Error(`Failed to create worktree "${wtRoot}": ${(r.stderr || r.stdout || r.error?.message || "git worktree add failed").trim()}`);
  }

  const workDir = prefix ? path.join(wtRoot, prefix) : wtRoot;
  const { copiedFiles, skippedUnsafe } = copyWorktreeIncludes(root, workDir);
  return { worktreeDir: workDir, worktreeRoot: wtRoot, branch: targetBranch, copiedFiles, skippedUnsafe };
}

/** Commits a verified slice cleanly using Conventional Commits (never stages .claude/HANDOFF.md, zero Co-Authored-By). */
export function commitSlice(worktreeDir, { sliceId, goal }) {
  spawnSync("git", ["add", "-A"], { cwd: worktreeDir, encoding: "utf8", windowsHide: true });
  spawnSync("git", ["reset", "--", ".claude/HANDOFF.md"], { cwd: worktreeDir, encoding: "utf8", windowsHide: true });
  const diff = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: worktreeDir, windowsHide: true });
  if (diff.status === 0) return { committed: false, hash: git(worktreeDir, "rev-parse", "HEAD") };
  const cleanGoal = String(goal || "complete slice").replace(/\s+/g, " ").trim().slice(0, 72);
  const msg = `feat(${sliceId}): ${cleanGoal}`;
  const r = spawnSync("git", ["commit", "-m", msg], { cwd: worktreeDir, encoding: "utf8", windowsHide: true });
  if (r.status !== 0) {
    throw new Error(`Failed to commit Slice ${sliceId}: ${(r.stderr || r.stdout || "git commit failed").trim()}`);
  }
  return { committed: true, hash: git(worktreeDir, "rev-parse", "HEAD") };
}

/** Rolls back uncommitted tracked + untracked files inside a worktree to `commitHash` while preserving .claude/HANDOFF.md. */
export function rollbackToCommit(worktreeDir, commitHash) {
  if (!commitHash) return;
  spawnSync("git", ["reset", "--hard", commitHash], { cwd: worktreeDir, encoding: "utf8", windowsHide: true });
  spawnSync("git", ["clean", "-fd", "-e", ".claude/HANDOFF.md"], { cwd: worktreeDir, encoding: "utf8", windowsHide: true });
}

/** Removes a worktree created by createLoopWorktree. */
export function removeLoopWorktree(repoDir, worktreeDir) {
  spawnSync("git", ["worktree", "remove", "--force", worktreeDir], { cwd: repoDir, encoding: "utf8", windowsHide: true });
  try { fs.rmSync(worktreeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* best-effort */ }
}
