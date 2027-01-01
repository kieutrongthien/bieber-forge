// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// forge-status: where are we?
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { commit, git, guarded, project, put, ROOT, run } from "./helpers.mjs";

const STATUS = path.join(ROOT, "templates/hooks/forge-status.mjs");
const claude = { CLAUDECODE: "", FORGE_TOOL: "claude", FORGE_SESSION: "a" };
const codex = { CLAUDECODE: "", FORGE_TOOL: "codex", FORGE_SESSION: "" };
const status = (dir, args = [], env = claude) => { const r = run(dir, STATUS, args, { env }); assert.equal(r.code, 0, r.err); return r.out; };
const LOGIN = "# Login by mail\nStatus: approved 2027-01-01\nBranch: main\n\n## Acceptance checks\n- [x] 1. a\n- [ ] 2. b\n\n## Now\n- Write the text of the mail in src/mail.js\n";
const json = (dir) => JSON.parse(status(dir, ["--json"]));

test("status: open work with its next step, git, the check, and nothing to look at", () => {
  const dir = project({ "a.js": "1\n", "docs/work/login.md": LOGIN });
  put(dir, { "a.js": "2\n", "b c.js": "1\n" });
  const out = status(dir);
  assert.match(out, /- docs\/work\/login\.md: Login by mail \(open, 1 of 2 checks seen, branch main\)\n {2}Next: Write the text of the mail in src\/mail\.js/);
  assert.match(out, /Git: main at \w+ x, 2 uncommitted: a\.js, b c\.js/);
  assert.match(out, /Check: no check command/);
  assert.doesNotMatch(out, /Look at/);
});

test("status: an empty project, a new repository and a folder without git", () => {
  assert.match(status(project({ "a.js": "1\n" })), /^No open work in docs\/work\/\.\nGit: main at/);
  assert.match(status(project({})), /Git: main, no commit yet, nothing uncommitted/);
  assert.match(status(project({ "docs/work/login.md": LOGIN }, { repo: false })), /login\.md[\s\S]*Git: this folder is not a repository/);
});

test("status: what contradicts the rest is named", () => {
  const dir = project({
    "docs/work/old.md": "# Old\nStatus: done\n", "docs/work/note.md": "# Note\n",
    "docs/work/ticked.md": "# T\nStatus: approved\n- [x] a\n## Now\nnothing\n", "docs/work/lost.md": "# L\nStatus: approved\n",
    "docs/work/merged.md": "# M\nStatus: approved\nBranch: feat/m\n## Now\ngo\n", "docs/work/new.md": "# N\nStatus: approved\nBranch: feat/n\n## Now\ngo\n",
  });
  git(dir, "switch", "-q", "-c", "feat/m"); put(dir, { "m.js": "1\n" }); commit(dir);
  git(dir, "switch", "-q", "main"); git(dir, "merge", "-q", "--no-ff", "-m", "m", "feat/m"); git(dir, "branch", "feat/n");
  const old = new Date(Date.now() - 40 * 86400e3);
  put(dir, { "docs/work/stale.md": LOGIN }); fs.utimesSync(path.join(dir, "docs/work/stale.md"), old, old);
  const all = json(dir).problems.join("\n");
  assert.match(all, /old\.md is done\. Move it to docs\/archive\//);
  assert.match(all, /note\.md has no "Status:"/);
  assert.match(all, /ticked\.md: every check is ticked/);
  assert.match(all, /lost\.md has no next step/);
  assert.match(all, /merged\.md is open, but its branch feat\/m is merged into main/);
  assert.match(all, /stale\.md was not touched for 40 days/);
  assert.doesNotMatch(all, /new\.md/, "a branch that was just created is not merged work");
  assert.match(status(dir), /- and 1 more: --json shows all/);
});

test("status: branches that are not merged, and a file that two worktrees change at once", () => {
  const dir = project({ "a.js": "1\n" });
  git(dir, "switch", "-q", "-c", "feat/x"); put(dir, { "x.js": "1\n" }); commit(dir); git(dir, "switch", "-q", "main");
  git(dir, "worktree", "add", "-q", `${dir}-w`, "feat/x");
  put(dir, { "a.js": "2\n" }); put(`${dir}-w`, { "a.js": "3\n" });
  const out = status(dir);
  assert.match(out, /Not in main: feat\/x \(1 commit, just now\)/);
  assert.match(out, /Also changed in the worktree .*-w: a\.js/);
});

test("status: the work of this branch comes first, and drafts come last", () => {
  const w = (status, branch) => `# W\nStatus: ${status}\n${branch ? `Branch: ${branch}\n` : ""}## Now\ngo\n`;
  const dir = project({ "docs/work/a.md": w("draft"), "docs/work/b.md": w("approved", "other"), "docs/work/c.md": w("approved", "main") });
  assert.deepEqual(json(dir).work.map((x) => x.file), ["docs/work/c.md", "docs/work/b.md", "docs/work/a.md"]);
});

test("status: another tool sees who is working on what, until the work is released", () => {
  const dir = project({ "docs/work/login.md": LOGIN });
  assert.match(status(dir, ["--claim", "login"]), /^Claimed docs\/work\/login\.md/);
  assert.doesNotMatch(status(dir), /In use by/);
  assert.match(status(dir, [], codex), /In use by claude on main, just now/);
  assert.match(status(dir, ["--claim", "docs/work/login.md"], codex), /Careful: claude works on it too/);
  assert.match(status(dir, ["--release"]), /Ended 1 claim\./);
  assert.match(status(dir), /In use by codex/);
  const r = run(dir, STATUS, ["--claim", "../other.md"], { env: claude });
  assert.equal(r.code, 1); assert.match(r.err, /there is no work file/);
});

test("status: stays under 400 tokens in the worst case and says that it was cut", () => {
  const long = "ế".repeat(900);
  const dir = project(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`docs/work/${"n".repeat(60)}${i}.md`, `# ${long}\nStatus: approved\nBranch: gone\n## Now\n${long}\n`])));
  const out = status(dir);
  assert.ok(Buffer.byteLength(out) <= 1601, `${Buffer.byteLength(out)}`);
  assert.match(out, /cut\. All of it: node/);
});

test("status: the check counts only for the files as they are now", () => {
  const p = guarded();
  p.start(); put(p.dir, { "a.js": "2\n" }); p.stop();
  assert.match(status(p.dir), /Check: passes for these files/);
  put(p.dir, { "a.js": "3\n" });
  assert.match(status(p.dir), /Check: not run since the last change/);
  p.bad(); p.stop();
  assert.match(status(p.dir), /Check: FAILS for these files/);
});

test("status: an active handoff is open work, and broken settings are named", () => {
  const dir = project({ ".claude/forge.json": "{oops" });
  put(dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: milestone_demo\nSlice: S1.2 - Pay\n\n## Exact Next Step\n\n- Show the demo\n\n## Dead Ends Tried\n\n- none\n" });
  const out = status(dir);
  assert.match(out, /\.claude\/HANDOFF\.md: S1\.2 - Pay \(milestone_demo\)\n {2}Next: Show the demo\n/);
  assert.match(out, /forge\.json is not valid JSON/);
});

test("status: names everything that needs a person's yes, and says when the list goes on", () => {
  const red = (redZone) => status(project({ "a.js": "1\n", ".claude/forge.json": JSON.stringify({ version: 1, redZone }) }));
  assert.match(red(["src/pay.js", "db/**"]), /^Only with a person's yes: changes to src\/pay\.js, db\/\*\* \(the whole list\), and weaker tests$/m);
  assert.match(red(Array.from({ length: 8 }, (_, i) => `s${i}`)), /s5 and 2 more in \.claude\/forge\.json, and weaker tests/);
  for (const none of [undefined, [], "src", [1, " "]]) assert.doesNotMatch(red(none), /person's yes/);
});

test("status: a plan that went on in another branch is shown as it stands there, also when this folder never had it", () => {
  const plan = (status, now) => `# Moving\nStatus: ${status}\n## Now\n${now}\n`;
  const at = (dir, when, ...a) => { const r = spawnSync("git", a, { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: when, GIT_AUTHOR_DATE: when } }); assert.equal(r.status, 0, r.stderr); };
  const dir = project({ "docs/work/moving.md": plan("draft", "ask"), "docs/work/old.md": plan("approved 2027-01-01", "finish it") });
  const tree = path.join(path.dirname(dir), `${path.basename(dir)} there`);
  git(dir, "worktree", "add", "-q", "-b", "feat/moving", tree);
  put(tree, { "docs/work/moving.md": plan("approved 2027-01-02", "build the second part"), "docs/work/new.md": plan("approved 2027-01-02", "only there") });
  fs.rmSync(path.join(tree, "docs/work/old.md"));
  git(tree, "add", "-A"); at(tree, "2099-01-01T00:00:00Z", "commit", "-qm", "on");
  const text = () => status(dir);
  assert.match(text(), /moving\.md: Moving \(open/);
  assert.match(text(), /stands on feat\/moving, in .* there\. Read and change it there[\s\S]*build the second part/);
  assert.match(text(), /new\.md[\s\S]*only there/);
  assert.match(text(), /old\.md is gone on feat\/moving, so it is probably finished there/);
  put(dir, { "docs/work/moving.md": plan("approved 2027-01-03", "changed here just now") });
  assert.match(text(), /changed here just now/); assert.doesNotMatch(text(), /build the second part/);
});
