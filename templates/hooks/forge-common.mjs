// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Shared by the other files in this folder.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const windows = process.platform === "win32";
export const say = (message) => process.stdout.write(JSON.stringify({ systemMessage: `bieber-forge: ${message}` }));

/** The JSON that Claude Code sends to a hook. Empty when the script is started by hand. */
export function readInput() {
  if (process.stdin.isTTY) return {};
  try { return JSON.parse(fs.readFileSync(0, "utf8")); } catch { return {}; }
}

export function git(dir, args) {
  const r = spawnSync("git", ["--no-optional-locks", ...args], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 29, windowsHide: true });
  return r.status === 0 ? r.stdout : null;
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };

/** Where a folder sits in git, or null outside a repository. */
export function locate(dir) {
  const out = git(dir, ["rev-parse", "--show-toplevel", "--git-common-dir", "--git-dir"]);
  if (out === null) return null;
  const [top, common, gitDir] = out.split("\n");
  return { top: real(top), common: real(path.resolve(dir, common)), gitDir: real(path.resolve(dir, gitDir)) };
}

/**
 * The project folder the agent is working in. CLAUDE_PROJECT_DIR stays at the folder where the
 * session started, also after the agent moved to another worktree. `dir` says where it is now.
 */
export function projectRoot(dir) {
  const home = real(process.env.CLAUDE_PROJECT_DIR || process.cwd());
  if (!dir || !fs.existsSync(dir)) return home;
  const there = locate(dir);
  const here = there && locate(home);
  if (!here || there.common !== here.common || there.top === here.top) return home;
  const moved = path.join(there.top, path.relative(here.top, home));
  return fs.existsSync(moved) ? moved : there.top;
}

/** forge.json is shared with the team, forge.local.json is personal and wins. */
export function readConfig(root) {
  const read = (dir, name) => {
    const file = path.join(dir, ".claude", name);
    if (!fs.existsSync(file)) return null;
    try { return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); } catch (e) { return { error: `${name} is not valid JSON (${e.message})` }; }
  };
  const realRoot = real(root);
  const home = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const realHome = real(home);
  let fallback = null;
  if (realHome !== realRoot) {
    const here = locate(realRoot);
    const there = here && locate(realHome);
    if (there && here.common === there.common && path.relative(here.top, realRoot) === path.relative(there.top, realHome)) {
      fallback = realHome;
    }
  }
  const pick = (name) => read(realRoot, name) ?? (fallback ? read(fallback, name) : null) ?? {};
  return { ...pick("forge.json"), ...pick("forge.local.json") };
}

/** "*.md" matches a name anywhere. A pattern with a slash matches from the project root. */
export function matcher(patterns = []) {
  const list = patterns.map((p) => {
    const body = p.replace(/^\.?\//, "").replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/|\*\*|\*|\?/g, (m) => ({ "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*", "?": "[^/]" })[m]);
    return new RegExp(p.includes("/") ? `^${body}$` : `(?:^|/)${body}$`);
  });
  return (file) => list.some((re) => re.test(file));
}

// Files that are new or changed are read, up to these limits. Beyond them size and time stand in for the content.
const MAX_FILE = 1 << 20;
const MAX_TOTAL = 32 << 20;

function describe(file, algorithm, budget) {
  let s;
  try { s = fs.lstatSync(file); } catch { return null; }
  const mode = s.isSymbolicLink() ? "120000" : !windows && s.mode & 0o111 ? "100755" : "100644";
  const quick = `${mode} ${s.size}:${s.mtimeMs}`;
  if (!s.isSymbolicLink() && (!s.isFile() || s.size > MAX_FILE || budget.left < s.size)) return quick;
  try {
    const content = s.isSymbolicLink() ? Buffer.from(fs.readlinkSync(file)) : fs.readFileSync(file);
    budget.left -= content.length;
    // The same id that git gives the content, so a commit alone does not look like a change.
    return `${mode} ${crypto.createHash(algorithm).update(`blob ${content.length}\0`).update(content).digest("hex")}`;
  } catch { return quick; }
}

function gitFiles(top, prefix, files, budget) {
  const index = git(top, ["ls-files", "-s", "-z"]);
  const status = git(top, ["status", "--porcelain=v2", "-z", "-uall", "--ignore-submodules=none"]);
  if (index === null || status === null) return false;
  let algorithm = "sha1";
  for (const line of index.split("\0")) {
    if (!line) continue;
    const tab = line.indexOf("\t");
    const [mode, id] = line.slice(0, tab).split(" ");
    if (id.length === 64) algorithm = "sha256";
    files.set(prefix + line.slice(tab + 1), `${mode} ${id}`);
  }
  const nested = (rel) => {
    files.set(`${prefix}${rel}/`, "repository");
    return gitFiles(path.join(top, rel), `${prefix}${rel}/`, files, budget) || walk(path.join(top, rel), `${prefix}${rel}/`, files);
  };
  const records = status.split("\0");
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (!r || r[0] === "#" || r[0] === "!") continue;
    if (r[0] === "?") {
      const rel = r.slice(2);
      if (rel.endsWith("/")) nested(rel.slice(0, -1));
      else files.set(prefix + rel, describe(path.join(top, rel), algorithm, budget));
      continue;
    }
    const skip = { 1: 8, 2: 9, u: 10 }[r[0]];
    if (r[0] === "2") i++; // the old name follows as its own record
    const fields = r.split(" ");
    const rel = fields.slice(skip).join(" ");
    if (fields[2][0] === "S") { nested(rel); continue; }
    if (r[0] !== "u" && fields[1][1] === ".") continue; // staged, and the file on disk is the same
    const now = describe(path.join(top, rel), algorithm, budget);
    if (now === null) files.delete(prefix + rel); else files.set(prefix + rel, now);
  }
  return true;
}

const SKIP = /^(\.git|node_modules|vendor|dist|build|target|out|\.next|\.nuxt|\.output|\.venv|venv|__pycache__|coverage|\.gradle|\.godot)$/;
const MAX_WALK = 100000;

/** For folders that git cannot describe. Size and time stand in for the content. */
function walk(dir, prefix, files) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return true; }
  for (const e of entries) {
    if (SKIP.test(e.name)) continue;
    if (files.size > MAX_WALK) return false;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (!walk(full, `${prefix}${e.name}/`, files)) return false; continue; }
    try { const s = fs.lstatSync(full); files.set(prefix + e.name, `${s.size}:${s.mtimeMs}`); } catch { /* gone again */ }
  }
  return true;
}

/** One id for the state of all project files, the same before and after a commit. Changes nothing in the repository. */
export function fingerprint(root, place, ignore) {
  const files = new Map();
  const complete = place && gitFiles(place.top, "", files, { left: MAX_TOTAL });
  if (!complete) { files.clear(); if (!walk(root, "", files)) return { error: `there are more than ${MAX_WALK} files and git cannot list them` }; }
  const base = complete ? path.relative(place.top, root).split(path.sep).join("/") : "";
  const skip = matcher(ignore);
  const own = (f) => (base && f.startsWith(`${base}/`) ? f.slice(base.length + 1) : f);
  const names = [...files.keys()].filter((f) => !skip(own(f))).sort();
  const hash = crypto.createHash("sha1");
  for (const f of names) hash.update(`${f}\0${files.get(f)}\0`);
  return { id: hash.digest("hex"), names };
}

/** One small state file for each project folder in each worktree, outside the project's own files. */
export function stateStore(root, place, suffix = ".json") {
  const key = crypto.createHash("sha1").update(place ? path.relative(place.top, root) : root).digest("hex").slice(0, 12);
  let dir = place ? path.join(place.gitDir, "forge") : path.join(os.tmpdir(), `forge-${os.userInfo().username}`);
  const file = () => path.join(dir, `${key}${suffix}`);
  const read = () => { try { return JSON.parse(fs.readFileSync(file(), "utf8")); } catch { return {}; } };
  const write = (value) => {
    const temp = `${file()}.${process.pid}`;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(temp, JSON.stringify(value));
    fs.renameSync(temp, file());
  };
  return {
    file,
    read,
    write,
    update(change) {
      const state = read();
      change(state);
      write(state);
    },
  };
}

/** Git tells a hook which repository it is in. A check that uses git in other folders must not inherit that. */
const withoutGit = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^GIT_(DIR|INDEX_FILE|WORK_TREE|PREFIX|COMMON_DIR|OBJECT_DIRECTORY|QUARANTINE_PATH)$/.test(k)));

/** Runs the check command of a project and returns the end of its output. */
export async function runCheck(root, line, limitSeconds) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-run-"));
  const files = ["out", "err"].map((n) => path.join(dir, n));
  const handles = files.map((f) => fs.openSync(f, "w"));
  // Output goes to files, so a process left behind by the check cannot keep this hook waiting.
  const child = spawn(line, { cwd: root, shell: true, stdio: ["ignore", ...handles], detached: !windows, windowsHide: true, env: { ...withoutGit(process.env), NO_COLOR: "1", FORCE_COLOR: "0" } });
  const kill = (signal) => {
    if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    else try { process.kill(-child.pid, signal); } catch { /* already gone */ }
  };
  const clean = () => { try { handles.forEach((h) => fs.closeSync(h)); } catch { /* closed */ } fs.rmSync(dir, { recursive: true, force: true }); };
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => { kill("SIGKILL"); clean(); process.exit(1); });

  const exit = new Promise((resolve) => { child.on("error", () => resolve(127)); child.on("exit", (code) => resolve(code ?? 1)); });
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve("late"), limitSeconds * 1000); });
  let code = await Promise.race([exit, late]);
  clearTimeout(timer);
  const timedOut = code === "late";
  if (timedOut) {
    kill("SIGTERM");
    await Promise.race([exit, new Promise((r) => setTimeout(r, 2000))]);
    kill("SIGKILL"); // the whole group, also what ignored the first signal
    code = 1;
  }
  const output = ["output", "errors"].map((title, i) => section(title, files[i])).join("");
  clean();
  return { code, timedOut, output };
}

/** The end of a log, short enough for the agent to read all of it. */
function section(title, file) {
  const size = fs.statSync(file).size;
  const length = Math.min(size, 6000);
  const buffer = Buffer.alloc(length);
  const h = fs.openSync(file, "r");
  fs.readSync(h, buffer, 0, length, size - length);
  fs.closeSync(h);
  // eslint-disable-next-line no-control-regex
  const lines = buffer.toString("utf8").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").trim().split("\n").slice(-60).map((l) => (l.length > 500 ? `${l.slice(0, 500)}...` : l));
  return lines.join("").trim() ? `\n--- ${title}${size > length ? " (end)" : ""} ---\n${lines.join("\n")}\n` : "";
}

/** What the last run of the project check says about the files as they are now: pass, fail, unchecked, unknown, none or disabled. */
export function checkState(root, place, config) {
  if (config.check === false) return "disabled";
  if (!config.check?.command) return "none";
  const state = stateStore(root, place).read();
  const now = fingerprint(root, place, config.check.ignore);
  if (now.error) return "unknown";
  if (state.passed?.includes(now.id)) return "pass";
  if (state.failing && (state.failing.before === now.id || state.failing.after === now.id)) return "fail";
  return state.passed?.length || state.failing ? "unchecked" : "unknown";
}

/** Mechanical handoff snapshot written on PreCompact and read by SessionStart(compact). */
export const snapshotStore = (root, place) => stateStore(root, place, ".handoff.json");

/** Resolves the PO holdout scenarios directory (external default shared across worktrees, or opt-in repo folder). */
export function holdoutDir(root, place, config = {}) {
  const h = config?.holdout;
  if (h === false) return null;
  const realRoot = real(root);
  if (h?.mode === "repo") return path.resolve(realRoot, h.dir || ".forge-holdouts");
  if (h?.mode === "external" && h.dir) return path.resolve(h.dir);
  const rel = place ? path.relative(place.top, realRoot).split(path.sep).join("/") : "";
  const identity = place ? `${place.common}::${rel}` : realRoot;
  const baseName = path.basename(place ? (rel ? realRoot : path.dirname(place.common)) : realRoot).replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "project";
  const id = h?.projectId || `${baseName}-${crypto.createHash("sha1").update(identity).digest("hex").slice(0, 8)}`;
  const home = process.env.BIEBER_FORGE_HOLDOUT_HOME || path.join(os.homedir(), ".bieber-forge", "holdouts");
  return path.join(home, id);
}
