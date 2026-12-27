// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { apply, commit, git, guarded, message, project, put, run, session, temp } from "./helpers.mjs";

const posixOnly = { skip: process.platform === "win32" && "uses a POSIX shell" };

test("silent when nothing changed, blocks on failure, passes after the fix", () => {
  const p = guarded();
  p.start(); assert.equal(p.stop().code, 0); assert.equal(p.runs(), 0);
  p.bad(); const r = p.stop();
  assert.equal(r.code, 2); assert.match(r.err, /boom at line 7/); assert.match(r.err, /Do not weaken/);
  p.fixed(); put(p.dir, { "a.js": "2" });
  assert.equal(p.stop().code, 0); assert.equal(p.runs(), 2);
  assert.equal(p.stop().code, 0); assert.equal(p.runs(), 2, "same files are not checked twice");
  put(p.dir, { "new file.js": "x" }); p.stop(); assert.equal(p.runs(), 3);
  commit(p.dir); p.stop(); assert.equal(p.runs(), 3, "a commit alone does not start a run");
  assert.equal(git(p.dir, "status", "--porcelain"), "");
});

test("broken work that was already committed is caught", () => {
  const p = guarded(); p.start(); p.bad(); commit(p.dir);
  assert.equal(p.stop().code, 2);
});

test("a new session never marks broken work as good", () => {
  const p = guarded(); p.start(); p.bad();
  p.start({ id: "s2" }); // /clear or a second terminal, before the first stop
  const first = p.stop({ id: "s2" });
  assert.equal(first.code, 0, "what the session found is reported, not handed to the agent");
  assert.match(message(first), /did before this session.*NOT verified/);
  assert.equal(p.stop({ id: "s2" }).out, "", "once is enough");
  put(p.dir, { "a.js": "2" });
  assert.equal(p.stop({ id: "s2" }).code, 2, "after a change it blocks");
  assert.equal(p.stop().code, 2, "the first session is still blocked");
});

test("a new session after a known failure reports it again", () => {
  const p = guarded(); p.start(); p.bad(); assert.equal(p.stop().code, 2);
  put(p.dir, { "a.js": "2" }); p.start({ id: "s2" });
  assert.match(message(p.stop({ id: "s2" })), /NOT verified/);
});

test("a failure from before the session blocks once, not again and again", () => {
  const p = guarded(); p.bad(); p.start(); p.stop();
  put(p.dir, { "a.js": "2" });
  const r = p.stop(); assert.equal(r.code, 2); assert.match(r.err, /already failed when this session began/);
  assert.match(message(p.stop()), /NOT verified/);
});

test("lets go after three failures without a change, and starts over after one", () => {
  const p = guarded(); p.start(); p.bad();
  assert.equal(p.stop().code, 2); assert.equal(p.stop().code, 2);
  assert.match(message(p.stop()), /still fails after 3 attempts.*NOT verified/);
  assert.equal(p.stop().out, "");
  put(p.dir, { "a.js": "3" }); assert.equal(p.stop().code, 2);
});

test("lets go when the check itself writes files, and in the end always", () => {
  const p = guarded(); p.start();
  apply(p.dir, "--check", "node -e \"require('fs').writeFileSync('report.txt', String(process.hrtime.bigint())); process.exit(1)\"");
  put(p.dir, { "a.js": "2" });
  assert.deepEqual([1, 2, 3].map(() => p.stop().code), [2, 2, 0]);
  const q = guarded(); q.start(); q.bad();
  const codes = Array.from({ length: 10 }, (_, i) => { put(q.dir, { "a.js": `${i}` }); return q.stop().code; });
  assert.deepEqual(codes, [...Array(9).fill(2), 0]);
});

test("edits made while the check runs are checked at the next stop", async () => {
  const p = guarded(); p.start(); put(p.dir, { "a.js": "2" });
  const running = p.stopAsync({ SLOW: "1500" });
  while (!p.runs()) await new Promise((r) => setTimeout(r, 20));
  // The check has started and looks for BAD only at its end, so make a change it cannot see.
  put(p.dir, { "late.js": "x" });
  assert.equal(await running, 0);
  p.bad(); assert.equal(p.stop().code, 2);
  p.fixed(); const before = p.runs(); assert.equal(p.stop().code, 0); assert.equal(p.runs(), before + 1, "late.js was not counted as checked");
});

test("tells the user when the check keeps changing files", () => {
  const p = guarded(); p.start();
  apply(p.dir, "--check", "node -e \"require('fs').writeFileSync('report.txt', String(process.hrtime.bigint()))\"");
  const says = [1, 2, 3, 4].map(() => message(p.stop()));
  assert.equal(says.filter((m) => /files keep changing/.test(m)).length, 1);
});

test("follows the agent into another worktree", () => {
  const p = guarded(); p.start();
  const other = path.join(temp("wt"), "tree"); git(p.dir, "worktree", "add", "-q", other, "-b", "f");
  put(other, { BAD: "" });
  assert.equal(p.stop({ cwd: other }).code, 2);
  assert.equal(p.stop().code, 0, "the main checkout is fine");
});

test("a personal setup also works in a worktree, which does not have its files", () => {
  const dir = project({ "a.js": "1" });
  apply(dir, "--mode", "personal", "--check", "node -e \"process.exit(require('fs').existsSync('BAD') ? 1 : 0)\"");
  const p = session(dir); const other = path.join(temp("wt"), "tree"); git(dir, "worktree", "add", "-q", other, "-b", "f");
  put(other, { BAD: "" });
  assert.equal(p.stop({ cwd: other }).code, 2);
});

test("a subfolder or an unrelated folder as cwd still means this project", () => {
  const p = guarded({ files: { "src/x.js": "1" } }); p.start(); p.bad();
  assert.equal(p.stop({ cwd: path.join(p.dir, "src") }).code, 2);
  assert.equal(p.stop({ cwd: temp("else") }).code, 2);
});

test("two projects in one repository do not share a state", () => {
  const repo = project({ "a/x.js": "1", "b/x.js": "1" });
  const [a, b] = ["a", "b"].map((n) => { const d = path.join(repo, n); apply(d, "--mode", "shared", "--check", "node -e \"process.exit(require('fs').existsSync('BAD') ? 1 : 0)\""); return session(d); });
  commit(repo); a.start(); b.start(); a.bad();
  assert.equal(a.stop().code, 2); assert.equal(b.stop().code, 0); assert.equal(a.stop().code, 2);
});

test("sees changes inside submodules and nested repositories", () => {
  const lib = project({ "m.js": "1" });
  const p = guarded(); git(p.dir, "submodule", "add", "-q", lib, "mod"); commit(p.dir); p.start();
  put(p.dir, { "mod/BAD": "" }); assert.equal(p.stop().code, 2);
  const q = guarded(); q.start(); git(q.dir, "init", "-q", "nested"); put(q.dir, { "nested/f": "1", BAD: "" });
  assert.equal(q.stop().code, 2);
});

test("strict line end rules in git do not switch it off", () => {
  const p = guarded(); p.start();
  git(p.dir, "config", "core.autocrlf", "input"); git(p.dir, "config", "core.safecrlf", "true");
  put(p.dir, { "w.txt": "a\r\n", BAD: "" }); assert.equal(p.stop().code, 2);
});

test("an unreadable file does not switch it off", posixOnly, () => {
  const p = guarded(); p.start(); put(p.dir, { "db/data": "x" }); fs.chmodSync(path.join(p.dir, "db/data"), 0); p.bad();
  assert.equal(p.stop().code, 2);
});

test("works in a folder without git", () => {
  const p = guarded({ repo: false }); p.start(); p.bad(); assert.equal(p.stop().code, 2);
  p.fixed(); assert.equal(p.stop().code, 0); const n = p.runs(); p.stop(); assert.equal(p.runs(), n);
});

test("sees a same-size edit made in the same second as a commit", () => {
  const p = guarded();
  for (let i = 0; i < 2; i++) {
    while (Date.now() % 1000 > 150);
    put(p.dir, { "a.js": `${i}x` }); git(p.dir, "add", "-A"); put(p.dir, { "a.js": `${i}y` });
    const second = Math.floor(Date.now() / 1000); while (Math.floor(Date.now() / 1000) === second);
    p.stop(); const n = p.runs(); put(p.dir, { "a.js": `${i}x` }); p.stop();
    assert.equal(p.runs(), n + 1, "x and y are different states");
  }
});

test("a timeout is reported and leaves no process behind", posixOnly, () => {
  const p = guarded(); p.start();
  apply(p.dir, "--check", "sh -c 'trap \"\" TERM; sleep 4711 & sleep 4712'; true", "--check-timeout", "5");
  const began = Date.now(); const r = p.stop();
  assert.equal(r.code, 0); assert.match(message(r), /did not finish in 5 seconds.*NOT verified/);
  assert.ok(Date.now() - began < 10000);
  assert.equal(spawnSync("pgrep", ["-f", "sleep 471[12]"], { encoding: "utf8" }).stdout, "");
});

test("a background process left by the check does not hold the hook", posixOnly, () => {
  const p = guarded(); p.start(); apply(p.dir, "--check", "sleep 6 & true");
  const began = Date.now(); assert.equal(p.stop().code, 0); assert.ok(Date.now() - began < 4000);
});

test("a large untracked file costs almost nothing", () => {
  const p = guarded(); p.start();
  const f = fs.openSync(path.join(p.dir, "dump.sql"), "w"); fs.ftruncateSync(f, 600 * 1024 * 1024); fs.closeSync(f);
  p.stop(); const began = Date.now(); p.stop(); assert.ok(Date.now() - began < 1000);
});

test("the output is short, keeps both streams and puts the instruction first", () => {
  const p = guarded(); p.start();
  put(p.dir, { "noisy.cjs": "console.log('REAL ERROR'); for (let i = 0; i < 200; i++) console.error('warning ' + i); console.log('x'.repeat(100000)); console.log('\\u001b[31mlast line'); process.exit(1)" });
  apply(p.dir, "--check", "node noisy.cjs");
  const { err } = p.stop();
  assert.ok(err.length < 14000, `${err.length}`); assert.match(err, /warning 199/); assert.match(err, /\nlast line/); assert.ok(err.indexOf("Fix the cause") < err.indexOf("---"));
});

test("files listed under ignore do not start a run", () => {
  const p = guarded({ args: ["--check-ignore", "*.md", "--check-ignore", "docs/**"] }); p.start();
  put(p.dir, { "README.md": "x", "docs/a/b.txt": "x" }); p.stop(); assert.equal(p.runs(), 0);
  put(p.dir, { "docs.js": "x" }); p.stop(); assert.equal(p.runs(), 1);
});

test("without a command it reminds the agent once, when code exists", () => {
  const dir = project(); apply(dir, "--mode", "shared"); const p = session(dir); p.start();
  assert.equal(p.stop().code, 0);
  put(dir, { "src/a.ts": "1" }); const r = p.stop(); assert.equal(r.code, 2); assert.match(r.err, /no check command yet/);
  assert.equal(p.stop().code, 0);
  apply(dir, "--check", "none"); assert.equal(p.stop().code, 0);
});

test("a broken forge.json is reported", () => {
  const p = guarded(); put(p.dir, { ".claude/forge.json": "{" });
  assert.match(message(p.stop()), /not valid JSON.*did not run/);
});

test("can be started by hand, without input", () => {
  const p = guarded(); p.bad();
  assert.equal(run(p.dir, path.join(p.dir, ".claude/hooks/forge-check.mjs"), [], { env: { RUNS: path.join(p.dir, ".git/runs") } }).code, 2);
});
