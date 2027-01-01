// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { fileURLToPath } from "node:url";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const script = (name) => path.join(ROOT, "scripts", name);

// A space and Vietnamese letters, because real paths have them.
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "bieber forge thử ")));
let count = 0;
after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
// Loop worktrees go to the home folder. Tests keep them with their other files.
process.env.BIEBER_FORGE_WORKTREE_HOME = path.join(base, "worktrees");

export const temp = (name = "p") => { const d = path.join(base, `${name}${++count}`); fs.mkdirSync(d); return d; };

export function run(dir, file, args = [], { env, input = "" } = {}) {
  const r = spawnSync("node", [file, ...args], { cwd: dir, encoding: "utf8", input, env: { ...process.env, CLAUDE_CONFIG_DIR: base, CLAUDE_PROJECT_DIR: dir, ...env } });
  return { code: r.status, out: r.stdout, err: r.stderr, json: () => JSON.parse(r.stdout) };
}

export function git(dir, ...a) {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "protocol.file.allow=always", ...a], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${a.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

export function put(dir, files) {
  for (const [f, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), c);
  }
}

/** Prepares a test. The gate that apply.mjs installs has its own tests, which commit for real. */
export const commit = (dir) => { git(dir, "add", "-A"); git(dir, "commit", "-qnm", "x", "--allow-empty"); };

export function project(files = {}, { repo = true } = {}) {
  const dir = temp();
  put(dir, files);
  if (repo) {
    git(dir, "init", "-q", "-b", "main");
    git(dir, "config", "user.name", "t");
    git(dir, "config", "user.email", "t@t");
    if (Object.keys(files).length) commit(dir);
  }
  return dir;
}

export function apply(dir, ...args) {
  const r = run(dir, script("apply.mjs"), ["--dir", dir, ...args]);
  assert.equal(r.code, 0, r.err);
  return r.json();
}

/** The check of the test projects: work is broken while a file named BAD exists. Counts its runs outside the project. */
const CHECK = `const fs = require("fs"), path = require("path");
fs.appendFileSync(process.env.RUNS, ".");
if (process.env.SLOW) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.SLOW));
if (fs.existsSync(path.join(process.cwd(), "BAD")) || fs.existsSync(path.join(process.cwd(), "mod", "BAD"))) { console.log("boom at line 7"); process.exit(1); }`;

/** A project with the hook installed and committed. */
export function guarded({ args = [], repo = true, files = {} } = {}) {
  const dir = project({ "check.cjs": CHECK, "a.js": "1", ...files }, { repo });
  apply(dir, "--mode", "shared", "--check", "node check.cjs", ...args);
  if (repo) commit(dir);
  return session(dir);
}

export function session(dir, id = "s1") {
  const runs = path.join(base, `runs${++count}`);
  fs.writeFileSync(runs, "");
  const call = (event, args, { cwd = dir, env = {}, id: other = id } = {}) => run(dir, path.join(dir, ".claude/hooks/forge-check.mjs"), args, { env: { RUNS: runs, ...env }, input: JSON.stringify({ session_id: other, cwd, hook_event_name: event }) });
  return {
    dir, id,
    start: (o) => call("SessionStart", ["--baseline"], o),
    stop: (o) => call("Stop", [], o),
    stopAsync: (env) => new Promise((resolve) => {
      const child = spawn("node", [path.join(dir, ".claude/hooks/forge-check.mjs")], { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir, RUNS: runs, ...env }, stdio: ["pipe", "ignore", "ignore"] });
      child.stdin.end(JSON.stringify({ session_id: id, cwd: dir }));
      child.on("exit", resolve);
    }),
    runs: () => fs.readFileSync(runs, "utf8").length,
    bad: () => put(dir, { BAD: "" }),
    fixed: () => fs.rmSync(path.join(dir, "BAD")),
  };
}

export const message = (r) => (r.out ? r.json().systemMessage : "");
