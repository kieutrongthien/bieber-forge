// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// The gate that git runs, tried with real commits and pushes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { apply, git, project, put, run, script, temp } from "./helpers.mjs";

const person = { CLAUDECODE: "", FORGE_TOOL: "", FORGE_SESSION: "" };
const agent = (tool, session = "") => ({ CLAUDECODE: "", FORGE_TOOL: tool, FORGE_SESSION: session });
const KEY = ["sk", "ant", "api03", "a1B2c3D4e5F6g7H8i9J0k1L2"].join("-");
const TEST = 'import { test } from "node:test";\ntest("a", () => { assert.equal(a(), 1); });\ntest("b", () => { assert.equal(b(), 2); });\n';
const CHECK = 'const fs = require("fs"); if (process.env.RUNS) fs.appendFileSync(process.env.RUNS, "."); if (fs.existsSync("BAD")) { console.log("boom at line 7"); process.exit(1); }';

function gitAs(dir, env, ...a) {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
  return { code: r.status, err: r.stderr };
}
const tryCommit = (dir, files, { env = person, message = "x" } = {}) => { put(dir, files); git(dir, "add", "-A"); return gitAs(dir, env, "commit", "-qm", message); };
function gated(files = {}, ...args) {
  const dir = project({ "a.js": "1\n", "a.test.js": TEST, "check.cjs": CHECK, ...files });
  apply(dir, "--mode", "shared", "--check", "node check.cjs", ...args);
  const r = tryCommit(dir, {}, { message: "setup" });
  assert.equal(r.code, 0, r.err);
  return dir;
}
const reset = (dir) => { git(dir, "reset", "-q", "--hard"); git(dir, "clean", "-qfd"); };

test("gate: an honest commit passes without a word", () => {
  const dir = gated();
  assert.deepEqual(tryCommit(dir, { "a.js": "2\n", "a.test.js": `${TEST}test("c", () => { assert.equal(c(), 3); });\n`, ".env.example": "API_KEY=\n" }), { code: 0, err: "" });
});

test("gate: a secret is stopped for everybody, and its value is never shown", () => {
  const dir = gated();
  for (const env of [person, agent("claude"), agent("codex")]) {
    const r = tryCommit(dir, { "src/pay.js": `\nconst key = "${KEY}";\n` }, { env });
    assert.equal(r.code, 1);
    assert.match(r.err, /the commit was stopped\.\n- \[secret\] src\/pay\.js:2 holds an Anthropic API key/);
    assert.ok(!r.err.includes(KEY));
    reset(dir);
  }
  const env = tryCommit(dir, { ".env": "NAME=shop\nDB_PASSWORD=correct-horse-9\n" });
  assert.match(env.err, /\.env:2 holds a value for DB_PASSWORD/); assert.ok(!env.err.includes("horse"));
  reset(dir);
  assert.equal(tryCommit(dir, { ".env": "NAME=shop\nDB_PASSWORD=\nAPI_KEY=your-key-here\nVITE_API_KEY=abcdefghijkl\nTOKEN=${TOKEN_FROM_CI}\n" }).code, 0);
  assert.equal(tryCommit(dir, { "fixture.js": `const key = "${KEY}"; // forge-guard-ignore\n` }).code, 0);
});

test("gate: only what is staged counts", () => {
  const dir = gated();
  put(dir, { "b.js": "1\n" }); git(dir, "add", "b.js"); put(dir, { "b.js": `"${KEY}"\n`, "new.js": `"${KEY}"\n` });
  assert.deepEqual(gitAs(dir, person, "commit", "-qm", "x"), { code: 0, err: "" });
  assert.equal(gitAs(dir, person, "commit", "-qam", "x").code, 1, "commit -a uses an index of its own");
});

test("gate: a weaker test needs the yes of a person, for exactly that change, and an agent cannot give it", () => {
  const dir = gated();
  const weak = { "a.test.js": TEST.split("\n").slice(0, 2).join("\n") + "\n" };
  const r = tryCommit(dir, weak, { env: agent("claude") });
  assert.equal(r.code, 1); assert.match(r.err, /\[weaker-tests\]/); assert.match(r.err, /--approve "<why>"/);
  const gate = path.join(dir, ".claude/hooks/forge-gate.mjs");
  const byAgent = run(dir, gate, ["--approve", "fine"], { env: agent("claude") });
  assert.equal(byAgent.code, 1); assert.match(byAgent.err, /this is for a person/);
  assert.equal(run(dir, gate, ["--approve", " "], { env: person }).code, 1);
  const yes = run(dir, gate, ["--approve", "b is gone"], { env: person });
  assert.match(yes.out, /Gate-Approved: b is gone/);
  put(dir, { "a.test.js": "// nothing\n" }); git(dir, "add", "-A");
  assert.equal(gitAs(dir, agent("claude"), "commit", "-qm", "x").code, 1, "another change is not approved");
  assert.equal(tryCommit(dir, weak, { env: agent("claude") }).code, 0);
  git(dir, "rm", "-q", "a.test.js");
  assert.match(gitAs(dir, person, "commit", "-qm", "x").err, /a\.test\.js was deleted/);
});

test("gate: the red zone asks, and other files do not", () => {
  const dir = gated({ "src/pay/a.js": "1\n" }, "--red", "src/pay/**");
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, ".claude/settings.json"), "utf8")).permissions.ask.includes("Edit(./src/pay/**)"));
  assert.equal(tryCommit(dir, { "src/other.js": "1\n" }).code, 0);
  const fresh = tryCommit(dir, { "src/pay/new.js": "1\n" });
  assert.equal(fresh.code, 0, "a new project must be able to begin"); assert.match(fresh.err, /New in the red zone: src\/pay\/new\.js/);
  const r = tryCommit(dir, { "src/pay/a.js": "2\n" });
  assert.equal(r.code, 1); assert.match(r.err, /\[red-zone\] src\/pay\/a\.js is in the red zone/);
  reset(dir); git(dir, "rm", "-q", "src/pay/a.js");
  assert.equal(gitAs(dir, person, "commit", "-qm", "x").code, 1, "deleting is a change too");
});

const WORK = "# Login by mail\nStatus: approved 2027-01-01\nBranch: feat/login\nPaths: src/login/, tests/\n\n## Now\n- go\n";

test("gate: files outside the agreed work are named and not stopped, and work is claimed by committing it", () => {
  const dir = gated({ "docs/work/login.md": WORK });
  git(dir, "switch", "-q", "-c", "feat/login");
  assert.deepEqual(tryCommit(dir, { "src/login/a.js": "1\n", "README.md": "x", "package-lock.json": "{}" }, { env: agent("claude", "1") }), { code: 0, err: "" });
  const r = tryCommit(dir, { "src/login/a.js": "2\n", "src/cart.js": "1\n" }, { env: agent("claude", "1") });
  assert.equal(r.code, 0);
  assert.match(r.err, /Outside the agreed work \(docs\/work\/login\.md, "Login by mail"\): src\/cart\.js\./);
  git(dir, "switch", "-q", "-c", "other", "main");
  const other = tryCommit(dir, { "src/login/b.js": "1\n" }, { env: agent("codex") });
  assert.equal(other.code, 0);
  assert.match(other.err, /claude works on docs\/work\/login\.md on feat\/login \(just now\) and may change the same files: src\/login\/b\.js/);
  assert.deepEqual(tryCommit(dir, { "src/login/b.js": "2\n" }, { env: person }), { code: 0, err: "" });
});

test("gate: a large change that nobody asked for in writing is named", () => {
  const dir = gated();
  const many = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`src/m${i}.js`, `${n}\n`]));
  assert.equal(tryCommit(dir, many(10)).err, "");
  const r = tryCommit(dir, many(11));
  assert.equal(r.code, 0); assert.match(r.err, /A large change \(11 code files, 11 new lines\) that no file in docs\/work\/ asks for/);
  assert.match(tryCommit(dir, { "src/long.js": "x\n".repeat(600) }).err, /601 new lines|600 new lines/);
  assert.equal(tryCommit(dir, { ...many(12), "docs/work/big.md": "# Big\nStatus: approved\n" }).err, "", "the request is part of the commit");
  assert.equal(tryCommit(dir, { "package-lock.json": "x\n".repeat(900) }).err, "");
});

test("gate: a push runs the check once for the same files, and stops when it fails", () => {
  const dir = gated();
  const remote = temp("remote"); git(remote, "init", "-q", "--bare"); git(dir, "remote", "add", "origin", remote);
  const runs = path.join(temp(), "runs"); fs.writeFileSync(runs, "");
  const push = () => gitAs(dir, { ...person, RUNS: runs }, "push", "-q", "origin", "HEAD:refs/heads/main");
  const ok = push(); assert.equal(ok.code, 0, ok.err);
  tryCommit(dir, { "BAD": "" });
  const bad = push();
  assert.equal(bad.code, 1); assert.match(bad.err, /the push was stopped\.\n- \[check\] "node check\.cjs" fails[\s\S]*boom at line 7/);
  git(dir, "rm", "-q", "BAD"); gitAs(dir, person, "commit", "-qm", "repair");
  const again = push(); assert.equal(again.code, 0, again.err);
  assert.equal(fs.readFileSync(runs, "utf8").length, 2, "the files of the last push had passed already");
  put(dir, { "a.js": `"${KEY}"\n` }); git(dir, "add", "-A"); gitAs(dir, person, "commit", "-qnm", "hidden");
  put(dir, { "a.js": "1\n" }); git(dir, "add", "-A"); gitAs(dir, person, "commit", "-qm", "removed");
  assert.match(push().err, /A commit that is not pushed yet: a\.js:1 holds/);
});

test("gate: the check of a push is not confused by the repository that git names", () => {
  const dir = gated({ "check.cjs": 'const { execFileSync: x } = require("child_process"), fs = require("fs"), os = require("os"), path = require("path"); const d = fs.mkdtempSync(path.join(os.tmpdir(), "g-")); x("git", ["init", "-q"], { cwd: d }); const top = x("git", ["rev-parse", "--show-toplevel"], { cwd: d, encoding: "utf8" }).trim(); if (fs.realpathSync.native(top) !== fs.realpathSync.native(d)) process.exit(1);' });
  const r = run(dir, path.join(dir, ".claude/hooks/forge-gate.mjs"), ["--hook", "pre-push"], { env: { ...person, GIT_DIR: ".git" } });
  assert.equal(r.code, 0, r.err);
});

test("gate: in CI it catches what --no-verify let through, and reads an approval from the commit", () => {
  const dir = gated({}, "--red", "a.js");
  const gate = path.join(dir, ".claude/hooks/forge-gate.mjs");
  const ci = (...a) => run(dir, gate, ["--ci", ...a], { env: { ...person, GITHUB_BASE_REF: "", CI_MERGE_REQUEST_DIFF_BASE_SHA: "" } });
  git(dir, "switch", "-q", "-c", "pr");
  put(dir, { "a.js": "5\n", "k.js": `"${KEY}"\n`, BAD: "" }); git(dir, "rm", "-q", "a.test.js"); git(dir, "add", "-A"); gitAs(dir, person, "commit", "-qnm", "sneaky");
  const r = ci("--base", "main");
  assert.equal(r.code, 1);
  for (const rule of ["secret", "weaker-tests", "check"]) assert.match(r.err, new RegExp(`\\[${rule}\\]`));
  assert.match(r.err, /In the red zone, look at these yourself: a\.js/);
  assert.ok(!r.err.includes(KEY));
  git(dir, "reset", "-q", "--hard", "main");
  git(dir, "rm", "-q", "a.test.js"); gitAs(dir, person, "commit", "-qnm", "drop a\n\nGate-Approved: a is gone");
  const ok = ci();
  assert.equal(ok.code, 0, ok.err); assert.match(ok.err, /Approved in a commit: a is gone/);
});

test("gate: CI looks at all commits of a push, and says when it cannot compare", () => {
  const dir = gated();
  const gate = path.join(dir, ".claude/hooks/forge-gate.mjs");
  const before = git(dir, "rev-parse", "HEAD").trim();
  put(dir, { "k.js": `"${KEY}"\n` }); git(dir, "add", "-A"); git(dir, "commit", "-qnm", "1"); git(dir, "rm", "-q", "k.js"); git(dir, "commit", "-qnm", "2"); git(dir, "commit", "-qnm", "3", "--allow-empty");
  const event = path.join(temp(), "event.json"); fs.writeFileSync(event, JSON.stringify({ before }));
  const quiet = { ...person, GITHUB_BASE_REF: "", CI_MERGE_REQUEST_DIFF_BASE_SHA: "", CI_COMMIT_BEFORE_SHA: "", CI_DEFAULT_BRANCH: "", GITHUB_EVENT_PATH: "" };
  assert.match(run(dir, gate, ["--ci"], { env: { ...quiet, GITHUB_EVENT_PATH: event } }).err, /\[secret\] k\.js:1/);
  assert.equal(run(dir, gate, ["--ci"], { env: { ...quiet, CI_COMMIT_BEFORE_SHA: "0".repeat(40) } }).code, 0);
  const wrong = run(dir, gate, ["--ci", "--base", "nowhere"], { env: quiet });
  assert.equal(wrong.code, 1); assert.match(wrong.err, /no commit "nowhere"/);
  const shallow = path.join(temp(), "s"); git(dir, "clone", "-q", "--depth", "1", `file://${dir}`, shallow);
  assert.match(run(shallow, path.join(shallow, ".claude/hooks/forge-gate.mjs"), ["--ci"], { env: quiet }).err, /no earlier commit to compare with/);
});

test("gate: a merge with conflicts, the first commit, and broken settings do not trap anybody", () => {
  const dir = gated();
  git(dir, "switch", "-q", "-c", "theirs"); git(dir, "rm", "-q", "a.test.js"); gitAs(dir, person, "commit", "-qnm", "x"); assert.equal(tryCommit(dir, { "a.js": "theirs\n" }).code, 0);
  git(dir, "switch", "-q", "main"); tryCommit(dir, { "a.js": "ours\n" });
  gitAs(dir, person, "merge", "theirs");
  const merge = tryCommit(dir, { "a.js": "both\n" }); assert.equal(merge.code, 0, merge.err);
  const broken = tryCommit(dir, { ".claude/forge.json": "{oops" });
  assert.equal(broken.code, 0); assert.match(broken.err, /not valid JSON/);
  const fresh = project({}); apply(fresh, "--mode", "shared");
  assert.deepEqual(tryCommit(fresh, { "a.js": "1" }), { code: 0, err: "" });
});

test("gate: a damaged gate says so and lets the commit through, and CI fails", () => {
  const dir = gated();
  put(dir, { ".claude/hooks/forge-guard.mjs": "export const x = 1;\n" });
  const r = tryCommit(dir, { "a.js": "2\n" });
  assert.equal(r.code, 0); assert.match(r.err, /the gate could not start, so nothing was checked here/);
  assert.notEqual(run(dir, path.join(dir, ".claude/hooks/forge-gate.mjs"), ["--ci"], { env: person }).code, 0);
});

const hook = (dir, name = "pre-commit") => path.join(dir, ".git/hooks", name);

test("gate: it stands beside hooks that are there, can be installed again, and leaves them as they were", () => {
  const dir = project({ "a.js": "1" });
  const mine = "#!/bin/sh\necho mine ran >&2\nexit 0\n";
  fs.mkdirSync(path.dirname(hook(dir)), { recursive: true }); fs.writeFileSync(hook(dir), mine, { mode: 0o755 });
  apply(dir, "--mode", "shared"); const once = fs.readFileSync(hook(dir), "utf8");
  apply(dir); assert.equal(fs.readFileSync(hook(dir), "utf8"), once);
  assert.match(tryCommit(dir, { "k.js": `"${KEY}"` }).err, /\[secret\]/);
  reset(dir);
  apply(dir, "--mode", "shared"); // the files of the setup were not committed yet
  assert.match(tryCommit(dir, { "b.js": "1" }).err, /mine ran/);
  apply(dir, "--gate", "off");
  assert.equal(fs.readFileSync(hook(dir), "utf8"), mine);
  assert.equal(fs.existsSync(hook(dir, "pre-push")), false);
});

test("gate: Husky gets it in its tracked file, and hooks outside the project or in another language are left alone", () => {
  const husky = project({ "a.js": "1", ".husky/pre-commit": "npm test\n", ".husky/_/.gitignore": "*" });
  git(husky, "config", "core.hooksPath", ".husky/_");
  apply(husky, "--mode", "shared");
  const text = fs.readFileSync(path.join(husky, ".husky/pre-commit"), "utf8");
  assert.match(text, /^# bieber-forge gate[\s\S]*end\nnpm test\n$/);
  const personal = project({ "a.js": "1", ".husky/pre-commit": "npm test\n" }); git(personal, "config", "core.hooksPath", ".husky");
  assert.match(apply(personal, "--mode", "personal").warnings.join(), /your setup is personal/);
  assert.equal(git(personal, "status", "--porcelain"), "");
  const global = project({ "a.js": "1" }); const shared = temp("hooks"); git(global, "config", "core.hooksPath", shared);
  assert.match(apply(global, "--mode", "shared").warnings.join(), /serves other projects too/);
  assert.deepEqual(fs.readdirSync(shared), []);
  const py = project({ "a.js": "1" }); fs.mkdirSync(path.dirname(hook(py)), { recursive: true }); fs.writeFileSync(hook(py), "#!/usr/bin/env python3\n");
  assert.match(apply(py, "--mode", "shared").warnings.join(), /is not a shell script/);
  assert.equal(fs.readFileSync(hook(py), "utf8"), "#!/usr/bin/env python3\n");
});

test("gate: a new clone is told how to install it, and a personal setup also guards other worktrees", () => {
  const dir = gated();
  const clone = path.join(temp(), "it's a clone"); git(dir, "clone", "-q", dir, clone);
  const status = () => run(clone, path.join(clone, ".claude/hooks/forge-status.mjs"), [], { env: person }).out;
  assert.match(status(), /Git does not run the gate of this project in this clone\. Run: node \.claude\/hooks\/forge-gate\.mjs --install/);
  const r = run(clone, path.join(clone, ".claude/hooks/forge-gate.mjs"), ["--install"], { env: person });
  assert.match(r.out, /create: \.git\/hooks\/pre-commit/);
  assert.doesNotMatch(status(), /does not run the gate/);
  assert.equal(tryCommit(clone, { "k.js": `"${KEY}"` }).code, 1);

  const mine = project({ "a.js": "1" }); apply(mine, "--mode", "personal");
  assert.equal(git(mine, "status", "--porcelain"), "");
  const tree = `${mine}-tree`; git(mine, "worktree", "add", "-q", "-b", "t", tree);
  assert.match(tryCommit(tree, { "k.js": `"${KEY}"` }).err, /\[secret\]/);
});

test("gate: two projects in one repository each have their own", () => {
  const dir = project({ "shop/a.js": "1", "blog/a.js": "1" });
  put(dir, { "shop/pay.js": "1", "blog/pay.js": "1" }); git(dir, "add", "-A"); git(dir, "commit", "-qm", "both have it");
  for (const p of ["shop", "blog"]) run(dir, script("apply.mjs"), ["--dir", path.join(dir, p), "--mode", "shared", "--red", p === "shop" ? "pay.js" : "none.js"]);
  assert.equal(tryCommit(dir, {}).code, 0);
  assert.equal(tryCommit(dir, { "blog/pay.js": "2" }).code, 0);
  assert.match(tryCommit(dir, { "shop/pay.js": "2" }).err, /\[red-zone\] pay\.js/);
});
