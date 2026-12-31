// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Isolated git worktree management, safe .worktreeinclude copying, and transactional slice commits
// for scripts/factory-loop.mjs. Zero dependencies.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { git, readText } from "./lib.mjs";

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const PROTECTED_BRANCHES = new Set(["main", "master"]);

function isSafeIncludeEntry(raw) {
  const norm = raw.replace(/\\/g, "/").trim();
  if (!norm || norm.startsWith("/") || /^[A-Za-z]:/.test(norm)) return false;
  const parts = norm.split("/");
  if (parts.some((p) => p === ".." || p.toLowerCase() === ".git")) return false;
  return true;
}

function globToRegex(pattern) {
  const anchored = pattern.startsWith("./") || pattern.includes("/");
  const clean = pattern.replace(/^\.\/+/, "").replace(/\/+$/, "");
  const body = clean
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\/|\*\*|\*|\?/g, (m) => ({ "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*", "?": "[^/]" })[m]);
  // Match either the exact path or any file nested beneath a directory pattern.
  return new RegExp(anchored ? `^${body}(?:/.*)?$` : `(?:^|/)${body}(?:/.*)?$`);
}

function copyWorktreeIncludes(srcDir, dstDir) {
  const includeText = readText(path.join(srcDir, ".worktreeinclude"));
  const copiedFiles = [];
  const skippedUnsafe = [];
  if (!includeText) return { copiedFiles, skippedUnsafe };

  const entries = includeText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  const safePatterns = [];
  for (const entry of entries) {
    if (!isSafeIncludeEntry(entry)) skippedUnsafe.push(entry);
    else safePatterns.push(entry.replace(/\\/g, "/"));
  }
  if (!safePatterns.length) return { copiedFiles, skippedUnsafe };

  const realSrc = real(srcDir);
  // ONLY copy git-ignored files (skipping heavy dependency/build directories for speed) so unignored secrets are never committed.
  const ignoredOut = git(srcDir, "ls-files", "-o", "-i", "--exclude-standard", "-z", "--", ".", ":(exclude)node_modules", ":(exclude).venv", ":(exclude)venv", ":(exclude)target", ":(exclude)dist", ":(exclude)build");
  const candidates = ignoredOut ? ignoredOut.split("\0").filter(Boolean).map((f) => f.replace(/\\/g, "/")) : [];

  const regexes = safePatterns.map(globToRegex);
  for (const rel of candidates) {
    if (!regexes.some((re) => re.test(rel))) continue;
    const srcFile = path.resolve(srcDir, rel);
    const realFile = real(srcFile);
    const checkRel = path.relative(realSrc, realFile);
    const escapes = !checkRel || checkRel === ".." || checkRel.startsWith(`..${path.sep}`) || path.isAbsolute(checkRel);
    if (escapes || checkRel.split(path.sep).some((p) => p.toLowerCase() === ".git")) {
      skippedUnsafe.push(rel);
      continue;
    }
    let st;
    try { st = fs.statSync(srcFile); } catch { continue; }
    if (!st.isFile()) continue;
    const dstFile = path.join(dstDir, rel);
    fs.mkdirSync(path.dirname(dstFile), { recursive: true });
    fs.copyFileSync(srcFile, dstFile);
    copiedFiles.push(rel);
  }
  return { copiedFiles, skippedUnsafe };
}

function copyDirMissing(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const e of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, e.name);
    const d = path.join(dstDir, e.name);
    if (e.isDirectory()) copyDirMissing(s, d);
    else if (e.isFile() && !fs.existsSync(d)) fs.copyFileSync(s, d);
  }
}

/** Copies git-excluded personal-mode forge files (settings.local.json, hooks, living docs, rules, skills, CLAUDE.local.md, AGENTS.override.md) into a worktree. */
export function copyPersonalSetupToWorktree(callerRoot, worktreeDir) {
  const files = [
    ".claude/settings.local.json",
    ".claude/forge.local.json",
    ".claude/forge.json",
    ".claude/roadmap.md",
    ".claude/project-brief.md",
    ".claude/architecture.md",
    ".claude/design-system.md",
    ".claude/HANDOFF.md",
    "CLAUDE.local.md",
    "AGENTS.override.md",
  ];
  for (const rel of files) {
    const src = path.join(callerRoot, rel);
    const dst = path.join(worktreeDir, rel);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
  }
  for (const sub of ["hooks", "rules", "skills"]) {
    copyDirMissing(path.join(callerRoot, ".claude", sub), path.join(worktreeDir, ".claude", sub));
  }
}

/** Outside `.git` on purpose: Claude Code protects that folder, so a session could not edit a worktree inside it. */
function worktreeHome(commonDir) {
  const home = process.env.BIEBER_FORGE_WORKTREE_HOME || path.join(os.homedir(), ".bieber-forge", "worktrees");
  const id = crypto.createHash("sha1").update(real(commonDir)).digest("hex").slice(0, 8);
  return path.join(home, `${path.basename(path.dirname(commonDir))}-${id}`);
}

/** Creates an isolated git worktree under `~/.bieber-forge/worktrees/<repo>-<hash>/` on a new local branch. */
export function createLoopWorktree(repoDir, { milestone = "loop", branch = null } = {}) {
  const root = path.resolve(repoDir);
  const commonRaw = git(root, "rev-parse", "--git-common-dir");
  if (!commonRaw) throw new Error("--worktree requires a git repository.");
  const commonDir = path.resolve(root, commonRaw);
  const topRaw = git(root, "rev-parse", "--show-toplevel");
  const repoTop = topRaw ? path.resolve(topRaw) : root;
  const prefix = (git(root, "rev-parse", "--show-prefix") ?? "").replace(/\/$/, "");

  const stamp = `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-${crypto.randomBytes(2).toString("hex")}`;
  const safeMilestone = String(milestone || "loop").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "loop";
  const targetBranch = branch || `forge/${safeMilestone}-${stamp}`;
  if (PROTECTED_BRANCHES.has(targetBranch.toLowerCase())) {
    throw new Error(`--worktree-branch cannot target protected branch "${targetBranch}".`);
  }

  const wtRoot = path.join(worktreeHome(commonDir), `${safeMilestone}-${stamp}`);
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
  try {
    const topRes = copyWorktreeIncludes(repoTop, wtRoot);
    const subRes = prefix ? copyWorktreeIncludes(root, workDir) : { copiedFiles: [], skippedUnsafe: [] };
    const topRelToWorkDir = topRes.copiedFiles.map((f) => path.relative(workDir, path.join(wtRoot, f)).split(path.sep).join("/"));
    return {
      worktreeDir: workDir,
      worktreeRoot: wtRoot,
      branch: targetBranch,
      copiedFiles: [...new Set([...topRelToWorkDir, ...subRes.copiedFiles])],
      skippedUnsafe: [...new Set([...topRes.skippedUnsafe, ...subRes.skippedUnsafe])],
    };
  } catch (e) {
    removeLoopWorktree(root, wtRoot, targetBranch);
    throw e;
  }
}

/** Commits a verified slice cleanly using Conventional Commits (scoped to current project dir, never staging .claude/HANDOFF.md or copied include files, zero Co-Authored-By). */
export function commitSlice(worktreeDir, { sliceId, goal, excludePaths = [] }) {
  // The work skill deletes the work file of a finished slice. A worker that forgets would have it committed.
  const own = new RegExp(`^${String(sliceId).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([-_ ].*)?\\.md$`, "i");
  for (const rel of ["docs/work", ".claude/work"]) {
    const dir = path.join(worktreeDir, rel);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) if (own.test(name)) fs.rmSync(path.join(dir, name), { force: true });
  }
  spawnSync("git", ["add", "-A", "--", "."], { cwd: worktreeDir, encoding: "utf8", windowsHide: true });
  const unstage = [".claude/HANDOFF.md", ...excludePaths];
  spawnSync("git", ["reset", "--", ...unstage], { cwd: worktreeDir, encoding: "utf8", windowsHide: true });
  const diff = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: worktreeDir, windowsHide: true });
  if (diff.status === 0) return { committed: false, hash: git(worktreeDir, "rev-parse", "HEAD") };
  const prefix = `feat(${sliceId}): `;
  const room = 72 - prefix.length;
  let subject = String(goal || "complete slice").replace(/\s+/g, " ").trim();
  if (subject.length > room) subject = subject.slice(0, room + 1).replace(/\s+\S*$/, "").slice(0, room).replace(/[\s,;:.-]+$/, "");
  const msg = `${prefix}${subject}`;
  const identityArgs = [];
  if (!process.env.GIT_AUTHOR_NAME && !git(worktreeDir, "config", "user.name")) identityArgs.push("-c", "user.name=bieber-forge");
  if (!process.env.GIT_AUTHOR_EMAIL && !git(worktreeDir, "config", "user.email")) identityArgs.push("-c", "user.email=bieber-forge@local");
  const r = spawnSync("git", [...identityArgs, "commit", "-m", msg], { cwd: worktreeDir, encoding: "utf8", windowsHide: true });
  if (r.status !== 0) {
    throw new Error(`Failed to commit Slice ${sliceId}: ${(r.stderr || r.stdout || "git commit failed").trim()}`);
  }
  return { committed: true, hash: git(worktreeDir, "rev-parse", "HEAD") };
}

/** Rolls back uncommitted tracked + untracked files inside a worktree to `commitHash` while preserving .claude/HANDOFF.md (including in monorepo subdirectories). */
export function rollbackToCommit(worktreeDir, commitHash) {
  if (!commitHash) return;
  const prefix = (git(worktreeDir, "rev-parse", "--show-prefix") ?? "").replace(/\\/g, "/");
  spawnSync("git", ["reset", "--hard", commitHash], { cwd: worktreeDir, encoding: "utf8", windowsHide: true });
  spawnSync("git", ["clean", "-fd", "-e", `/${prefix}.claude/HANDOFF.md`], { cwd: worktreeDir, encoding: "utf8", windowsHide: true });
}

/** Removes a worktree created by createLoopWorktree and optionally deletes its newly created branch. */
export function removeLoopWorktree(repoDir, worktreeDir, branch = null) {
  spawnSync("git", ["worktree", "remove", "--force", worktreeDir], { cwd: repoDir, encoding: "utf8", windowsHide: true });
  try { fs.rmSync(worktreeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* best-effort */ }
  if (branch && !PROTECTED_BRANCHES.has(branch.toLowerCase())) {
    spawnSync("git", ["branch", "-D", branch], { cwd: repoDir, encoding: "utf8", windowsHide: true });
  }
}

/** Creates a short-lived worker worktree branched from `baseRef` (for parallel slice execution). */
export function createWorkerWorktree(integrationDir, { sliceId, baseRef = "HEAD" } = {}) {
  const root = path.resolve(integrationDir);
  const commonRaw = git(root, "rev-parse", "--git-common-dir");
  if (!commonRaw) throw new Error("--parallel requires a git repository.");
  const commonDir = path.resolve(root, commonRaw);
  const topRaw = git(root, "rev-parse", "--show-toplevel");
  const repoTop = topRaw ? path.resolve(topRaw) : root;
  const prefix = (git(root, "rev-parse", "--show-prefix") ?? "").replace(/\/$/, "");

  const stamp = `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-${crypto.randomBytes(3).toString("hex")}`;
  const safeSlice = String(sliceId || "slice").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "slice";
  const branch = `forge-worker/${safeSlice}-${stamp}`;
  const wtRoot = path.join(worktreeHome(commonDir), `worker-${safeSlice}-${stamp}`);
  fs.mkdirSync(path.dirname(wtRoot), { recursive: true });
  const r = spawnSync("git", ["worktree", "add", "-b", branch, wtRoot, baseRef], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (r.status !== 0) {
    throw new Error(`Failed to create worker worktree for ${sliceId}: ${(r.stderr || r.stdout || r.error?.message || "git worktree add failed").trim()}`);
  }
  const workDir = prefix ? path.join(wtRoot, prefix) : wtRoot;
  try {
    const topRes = copyWorktreeIncludes(repoTop, wtRoot);
    const subRes = prefix ? copyWorktreeIncludes(root, workDir) : { copiedFiles: [], skippedUnsafe: [] };
    const topRelToWorkDir = topRes.copiedFiles.map((f) => path.relative(workDir, path.join(wtRoot, f)).split(path.sep).join("/"));
    return {
      worktreeDir: workDir,
      worktreeRoot: wtRoot,
      branch,
      copiedFiles: [...new Set([...topRelToWorkDir, ...subRes.copiedFiles])],
      skippedUnsafe: [...new Set([...topRes.skippedUnsafe, ...subRes.skippedUnsafe])],
    };
  } catch (e) {
    removeLoopWorktree(root, wtRoot, branch);
    throw e;
  }
}

/** Lists cwd-relative POSIX paths changed since `baseRef` (working tree + untracked when headRef is null, or committed diff when headRef is set). */
export function changedFilesBetween(repoDir, baseRef, headRef = null) {
  const diffArgs = headRef
    ? ["-c", "core.quotePath=false", "diff", "--relative", "--name-only", "-z", baseRef, headRef, "--", "."]
    : ["-c", "core.quotePath=false", "diff", "--relative", "--name-only", "-z", baseRef, "--", "."];
  const diffOut = git(repoDir, ...diffArgs) ?? "";
  const untrackedOut = headRef ? "" : (git(repoDir, "-c", "core.quotePath=false", "ls-files", "--others", "--exclude-standard", "-z", "--", ".") ?? "");
  const set = new Set();
  for (const raw of `${diffOut}\0${untrackedOut}`.split("\0")) {
    if (!raw) continue;
    set.add(raw.replace(/\\/g, "/"));
  }
  return [...set];
}

/** Applies a worker commit onto `integrationDir` without committing yet, excluding metadata paths only if touched by the commit and aborting cleanly on conflict. */
export function cherryPickCommit(integrationDir, commitHash, { excludePaths = [] } = {}) {
  const r = spawnSync("git", ["cherry-pick", "--no-commit", commitHash], {
    cwd: integrationDir,
    encoding: "utf8",
    windowsHide: true,
  });
  if (r.status !== 0) {
    spawnSync("git", ["cherry-pick", "--abort"], { cwd: integrationDir, encoding: "utf8", windowsHide: true });
    rollbackToCommit(integrationDir, "HEAD");
    return { ok: false, conflict: true, error: (r.stderr || r.stdout || "cherry-pick conflict").trim() };
  }
  const stagedRaw = git(integrationDir, "-c", "core.quotePath=false", "diff", "--cached", "--relative", "--name-only", "-z") ?? "";
  const stagedSet = new Set(stagedRaw.split("\0").filter(Boolean).map((f) => f.replace(/\\/g, "/")));
  for (const rawRel of excludePaths) {
    const rel = String(rawRel ?? "").replace(/\\/g, "/").replace(/^\.\/+/, "");
    if (!rel || !stagedSet.has(rel)) continue;
    spawnSync("git", ["reset", "HEAD", "--", rel], { cwd: integrationDir, encoding: "utf8", windowsHide: true });
    const restore = spawnSync("git", ["checkout", "HEAD", "--", rel], { cwd: integrationDir, encoding: "utf8", windowsHide: true });
    if (restore.status !== 0) {
      try { fs.rmSync(path.join(integrationDir, rel), { force: true }); } catch { /* ignore */ }
    }
  }
  return { ok: true, conflict: false, error: null };
}
