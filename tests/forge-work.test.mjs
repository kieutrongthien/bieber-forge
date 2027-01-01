// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// What is open, and who is working on it.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { locate } from "../templates/hooks/forge-common.mjs";
import { claim, CLAIM_HOURS, isMerged, isMine, mainBranch, parseWork, places, readClaims, readWork, release, statusOf, who } from "../templates/hooks/forge-work.mjs";
import { commit, git, project, put } from "./helpers.mjs";

const claude = { tool: "claude", session: "a" };
const codex = { tool: "codex", session: "" };

test("work: the status is read from what people really write", () => {
  const is = (line) => statusOf(`# X\n\n${line}\n`).status;
  for (const l of ["Status: done", "**Status:** Completed", "Status: **Done** ✅", "status: shipped", "> Status: Approved 2026-12-28 (implemented on feat/x)", "| Status | Done |"]) assert.equal(is(l), "done", l);
  for (const l of ["Status: approved 2026-12-28", "Status: In progress", "Status: in_progress (80% done)", "Status: approved, not implemented yet"]) assert.equal(is(l), "open", l);
  assert.equal(is("Status: superseded by docs/b.md, which is done"), "dropped");
  assert.equal(is("Status: draft"), "draft");
  assert.equal(is("Status: blocked until the client is done"), "blocked");
  assert.equal(is("The status of this is unknown"), "");
  assert.equal(statusOf(`${"x\n".repeat(60)}Status: done\n`).status, "", "a status deep in the text belongs to something else");
});

test("work: a work file is read, also with Windows line ends, comments and folders as paths", () => {
  const w = parseWork("docs/work/a.md", "# Login\r\nStatus: approved 2027-01-01\r\nBranch: `feat/login`\r\nPaths: src/auth/, `tests/login.test.js`\r\n\r\n## Asked\r\n> let me in\r\n\r\n## Acceptance checks\r\n- [x] 1. a\r\n- [ ] 2. b\r\n\r\n## Slices\r\n- [ ] 1. c\r\n\r\n## Now\r\n<!-- hint -->\r\n- Write the mail text\r\n");
  assert.deepEqual([w.title, w.status, w.branch, w.paths, w.asked, w.next, w.seen, w.checks], ["Login", "open", "feat/login", ["src/auth/**", "tests/login.test.js"], true, "Write the mail text", 1, 2]);
  const bare = parseWork("docs/work/b.md", "just a note");
  assert.deepEqual([bare.title, bare.status, bare.paths, bare.next, bare.checks], ["b", "", [], "", 0]);
});

test("work: a project with an order of its own keeps it", () => {
  assert.deepEqual(places({}), { work: "docs/work", archive: "docs/archive" });
  assert.deepEqual(places({ mode: "personal" }), { work: ".claude/work", archive: ".claude/archive" });
  assert.deepEqual(places({ docs: { work: "./plans/open/" } }).work, "plans/open");
  const dir = project({ "plans/open/a.md": "# A\nStatus: draft\n", "plans/open/README.md": "# no work\n" });
  assert.deepEqual(readWork(dir, { docs: { work: "plans/open" } }).map((w) => w.file), ["plans/open/a.md"]);
  assert.deepEqual(readWork(dir, {}), []);
});

test("claims: other tools and worktrees see them, the same session renews its own, and old ones end by themselves", () => {
  const dir = project({ "a.js": "1" });
  const tree = `${dir}-tree`;
  git(dir, "worktree", "add", "-q", "-b", "other", tree);
  const here = locate(dir), there = locate(tree);
  const now = Date.now();
  claim(here.top, here, "docs/work/a.md", { me: claude, now: now - 1000 });
  claim(here.top, here, "docs/work/a.md", { me: claude, now });
  claim(there.top, there, "docs/work/b.md", { me: codex, now });
  const seen = readClaims(there.top, there, now);
  assert.deepEqual(seen.map((c) => [c.work, c.tool, c.branch]).sort(), [["docs/work/a.md", "claude", "main"], ["docs/work/b.md", "codex", "other"]]);
  assert.equal(git(dir, "status", "--porcelain"), "", "nothing appears in the project");
  const a = seen.find((c) => c.tool === "claude");
  assert.equal(isMine(a, here, claude), true);
  assert.equal(isMine(a, here, { tool: "", session: "" }), true, "a person looks at the work of their agent");
  assert.equal(isMine(a, here, { tool: "claude", session: "b" }), false);
  assert.equal(isMine(a, here, codex), false);
  assert.equal(isMine(a, there, claude), false);
  assert.equal(release(here.top, here, null, { me: codex }), 0);
  assert.equal(release(here.top, here, null, { me: claude }), 1);
  assert.deepEqual(readClaims(here.top, here, now + CLAIM_HOURS * 3600e3 + 1), []);
  assert.deepEqual(fs.readdirSync(path.join(here.common, "forge/claims")), []);
});

test("claims: projects in one repository are kept apart, and a folder without git has none", () => {
  const dir = project({ "a/x.js": "1", "b/y.js": "1" });
  const place = locate(dir);
  claim(path.join(place.top, "a"), place, "docs/work/a.md", { me: claude });
  assert.equal(readClaims(path.join(place.top, "a"), place).length, 1);
  assert.equal(readClaims(path.join(place.top, "b"), place).length, 0);
  assert.equal(claim(dir, null, "x"), null);
  assert.deepEqual(readClaims(dir, null), []);
});

test("who: the tool is known by what it puts into the environment", () => {
  assert.deepEqual(who({ CLAUDECODE: "1", CLAUDE_CODE_SESSION_ID: "s" }), { tool: "claude", session: "s" });
  assert.equal(who({ CODEX_SANDBOX: "seatbelt" }).tool, "codex");
  assert.equal(who({ CODEX_HOME: "/x" }).tool, "", "a setting of the user is no session");
  assert.equal(who({ GEMINI_CLI: "1" }).tool, "gemini");
  assert.deepEqual(who({}), { tool: "", session: "" });
});

test("branches: a squash merge counts as merged, and new work does not", () => {
  const dir = project({ "a.js": "1\n" });
  git(dir, "switch", "-q", "-c", "squashed"); put(dir, { "b.js": "2\n" }); commit(dir);
  git(dir, "switch", "-q", "-c", "fresh", "main"); put(dir, { "c.js": "3\n" }); commit(dir);
  git(dir, "switch", "-q", "main"); git(dir, "merge", "-q", "--squash", "squashed"); commit(dir);
  assert.equal(mainBranch(dir), "main");
  assert.equal(isMerged(dir, "squashed", "main"), true);
  assert.equal(isMerged(dir, "fresh", "main"), false);
});
