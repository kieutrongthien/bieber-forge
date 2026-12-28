// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { compare, judge, readScene } from "../scripts/relay.mjs";
import { commit, git, project, put, run, script, temp } from "./helpers.mjs";

const relay = (dir, args, options) => run(dir, script("relay.mjs"), args, options);
const load = 'const { mark } = await import((await import("node:url")).pathToFileURL(process.cwd() + "/mark.mjs"));\n';
const scene = (body) => { const f = path.join(temp("scene"), "scene.mjs"); fs.writeFileSync(f, load + body); return f; };
const OLD = "export const mark = (p) => (p === null ? null : Math.round(p));\n";

const row = 'const row = (name, said, got) => console.log(JSON.stringify({ case: name, said, got }));\n';

test("relay: sorts the cases by what was said, what was and what is", () => {
  const dir = project({ "mark.mjs": "export const mark = (p) => (p === null ? null : Math.floor(p));\n" });
  put(dir, { "mark.mjs": "export const mark = (p) => Math.round(p);\n" });
  const before = git(dir, "status", "--porcelain");
  const r = relay(dir, [scene(`${row}row("half", 90, mark(89.5)); row("whole", 3, mark(3)); row("no paper", undefined, mark(null)); row("text", "refused", mark("x")); row("new idea", undefined, mark(7));`)]);
  assert.equal(r.code, 0, r.err);
  const part = (title) => r.out.split("\n\n").find((x) => x.startsWith(title)) ?? "";
  assert.match(part("WRONG OR NOT DONE"), /^ {2}text: said "refused", was null, is null$/m);
  assert.match(part("CHANGED, AND NOBODY SAID SO"), /^ {2}no paper: was null, is 0$/m);
  assert.match(part("WRONG BEFORE, RIGHT NOW"), /^ {2}half: was 89, is 90$/m);
  assert.match(part("NOTHING SAID"), /^ {2}new idea: is 7$/m);
  assert.match(r.out, /AS SAID: 2 of 5/);
  assert.equal(git(dir, "status", "--porcelain"), before, "the project is as it was");
  assert.equal(git(dir, "worktree", "list").trim().split("\n").length, 1);
});

test("relay: a case that is gone, the order of keys and two cases of one name", () => {
  const was = readScene(['{"case":"a","got":1}', '{"case":"b","said":{"x":1,"y":2},"got":{"y":2,"x":1}}', "plain"]);
  const is = readScene(['{"case":"b","said":{"x":1,"y":2},"got":{"y":2,"x":1}}', '{"case":"b","said":1,"got":2}', "{not json"]);
  assert.deepEqual(was.text, ["plain"]);
  assert.deepEqual(is.text, ["{not json"]);
  const g = judge(was.cases, is.cases);
  assert.deepEqual(g.unasked.map((x) => x.name), ["a"]);
  assert.deepEqual(g.wrong.map((x) => x.name), ["b (2)"]);
  assert.equal(g.fine.length, 1);
});

test("relay: the new version finds what the old one saved", () => {
  const dir = project({ "mark.mjs": OLD });
  put(dir, { "mark.mjs": "export const mark = (p) => ({ value: p });\n" });
  const r = relay(dir, [scene('import fs from "node:fs";\nconst f = process.env.RELAY_STATE + "/saved.json";\nif (process.env.RELAY === "old") fs.writeFileSync(f, JSON.stringify(mark(3)));\nconsole.log(JSON.parse(fs.readFileSync(f)).value ?? "the saved mark is lost");\n')]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /the saved mark is lost/);
});

test("relay: compares with the commit before when all is committed, or with the one that is named", () => {
  const dir = project({ "mark.mjs": "export const mark = () => 1;\n" });
  const first = git(dir, "rev-parse", "HEAD").trim();
  for (const n of [2, 3]) { put(dir, { "mark.mjs": `export const mark = () => ${n};\n` }); commit(dir); }
  const show = scene("console.log(mark());\n");
  assert.match(relay(dir, [show]).out, /^- 2\n\+ 3$/m);
  assert.match(relay(dir, [show, "--base", first]).out, /^- 1\n\+ 3$/m);
  assert.match(relay(dir, ["--base", "nowhere", show]).err, /^relay: git rev-parse/);
});

test("relay: works in a folder of a repository, with borrowed packages and any command", () => {
  const dir = project({ "app/say.cjs": 'console.log("old", require("tiny"));\n', ".gitignore": "node_modules\n" });
  put(dir, { "app/node_modules/tiny/index.js": "module.exports = 7;\n", "app/say.cjs": 'console.log("new", require("tiny"));\n' });
  const r = relay(path.join(dir, "app"), ["--", "node", "say.cjs"]);
  assert.match(r.out, /^- old 7\n\+ new 7$/m, r.err);
  assert.ok(fs.existsSync(path.join(dir, "app/node_modules/tiny/index.js")), "the borrowed packages are still there");
});

test("relay: says so when the scene shows nothing, or fails in both versions", () => {
  const dir = project({ "mark.mjs": OLD });
  put(dir, { "mark.mjs": `${OLD}// a comment\n` });
  assert.match(relay(dir, [scene("console.log(mark(1));\n")]).out, /No difference/);
  assert.match(relay(dir, [scene("mark.nothing.here;\n")]).out, /fails in the same way with both versions/);
  assert.match(relay(dir, []).out, /what was SAID, what it WAS, what it IS[\s\S]*relay\.mjs scene\.mjs/);
  assert.match(relay(dir, ["missing.mjs"]).err, /no file/);
  assert.match(relay(project({}, { repo: false }), [scene("")]).err, /^relay: git/);
});

test("relay: lines keep their order, and only the changed ones are marked", () => {
  assert.deepEqual(compare(["a", "b", "c"], ["a", "x", "c", "d"]), ["  a", "- b", "+ x", "  c", "+ d"]);
  assert.deepEqual(compare([], []), []);
});
