// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// The two hooks of the plugin itself: the rules at the start and the second look at the end.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { avoidedCalls, changes, staleNames, usersOf } from "../hooks/changes.mjs";
import { commit, git, project, put, ROOT, run } from "./helpers.mjs";

const hook = (name) => path.join(ROOT, "hooks", `${name}.mjs`);
let count = 0;
/** A session: `start` and `stop` run the hooks as Claude Code does. */
function session(dir) {
  const session_id = `test-${process.pid}-${++count}`;
  const send = (name, input, env) => run(dir, hook(name), [], { env, input: JSON.stringify({ session_id, cwd: dir, ...input }) });
  return {
    start: (input = { source: "startup" }, env) => send("start", input, env),
    stop: (input = {}, env) => { const r = send("second-look", input, env); assert.equal(r.code, 0, r.err); assert.equal(r.err, ""); return r.out ? r.json().reason : null; },
  };
}
const shop = (more = {}) => project({
  "src/parse.js": "export const num = (cell) => parseInt(cell, 10) || 0;\n",
  "src/invoice.js": 'import { num } from "./parse.js";\nexport const total = (cells) => cells.reduce((s, c) => s + num(c), 0);\n',
  "src/stock.js": 'import { num } from "./parse.js";\nexport const level = (cell) => num(cell);\n',
  "README.md": "# Shop\n", ...more });

test("start: every session gets the rules, and can switch them off", () => {
  const dir = shop();
  const out = session(dir).start().json().hookSpecificOutput;
  assert.equal(out.hookEventName, "SessionStart");
  assert.equal(out.additionalContext, fs.readFileSync(path.join(ROOT, "hooks/rules.md"), "utf8").trim());
  assert.equal(session(dir).start(undefined, { BIEBER_FORGE: "off" }).out, "");
  put(dir, { ".claude/forge.json": '{"rules": false}' });
  assert.equal(session(dir).start().out, "");
});

test("second look: names who else uses the changed file, once for each state", () => {
  const dir = shop(), s = session(dir);
  s.start();
  assert.equal(s.stop(), null, "nothing changed");
  put(dir, { "src/parse.js": "export const num = (cell) => parseFloat(cell) || 0;\n" });
  const text = s.stop();
  assert.match(text, /src\/parse\.js is also used by src\/invoice\.js, src\/stock\.js/);
  assert.ok(Buffer.byteLength(text) / 4 <= 350, `${Buffer.byteLength(text) / 4} tokens`);
  assert.equal(s.stop(), null, "the same state again");
  put(dir, { "src/parse.js": "export const num = (cell) => Number(cell) || 0;\n" });
  assert.equal(s.stop({ stop_hook_active: true }), null, "never twice in a row");
});

test("second look: sees that a wrong shared function was only avoided", () => {
  const dir = shop(), s = session(dir);
  s.start();
  put(dir, { "src/invoice.js": "export const total = (cells) => cells.reduce((s, c) => s + (parseFloat(c) || 0), 0);\n" });
  assert.match(s.stop(), /You replaced a call of num\(\)\. src\/stock\.js still calls it/);
});

test("second look: finds a removed name in files outside the change, also as text", () => {
  const dir = shop({ "src/user.js": "export const user = (row) => ({ phone: row.phone });\n", "templates/user.html": "<p>{{phone}}</p>\n" }), s = session(dir);
  s.start();
  put(dir, { "src/user.js": "export const user = (row) => ({ numbers: row.numbers });\n" });
  assert.match(s.stop(), /`phone` is gone from the code you changed, but still stands in templates\/user\.html/);
});

test("second look: behavior without a test is a fact, a test file settles it", () => {
  const code = "export function a(x) {\n  if (!x) return 0;\n  const y = x * 2;\n  return y;\n}\n";
  const dir = shop(), s = session(dir);
  s.start();
  put(dir, { "src/new.js": code });
  assert.match(s.stop(), /no test was added or changed/);
  const other = shop(), t = session(other);
  t.start();
  put(other, { "src/new.js": code, "test/new.test.js": "// a test\n" });
  assert.equal(t.stop(), null);
});

test("second look: silent for a typo, for documents, for work from before the session, and when switched off", () => {
  const dir = shop({ "public/form.html": "<button>Sumbit</button>\n" });
  put(dir, { "src/parse.js": "// somebody is working here\n" });
  const s = session(dir);
  s.start();
  put(dir, { "public/form.html": "<button>Submit</button>\n", "docs/a.md": "text\n".repeat(20) });
  assert.equal(s.stop(), null);
  put(dir, { "src/stock.js": 'import { num } from "./parse.js";\nexport const level = (c) => num(c) + 1;\n', "src/parse.js": "export const num = Number;\n" });
  assert.equal(s.stop({}, { BIEBER_FORGE: "off" }), null);
  put(dir, { ".claude/forge.json": '{"secondLook": false}' });
  assert.equal(s.stop(), null);
});

test("second look: work that was committed during the session still counts", () => {
  const dir = shop(), s = session(dir);
  s.start();
  put(dir, { "src/parse.js": "export const num = (cell) => parseFloat(cell) || 0;\n" });
  commit(dir);
  assert.match(s.stop(), /src\/stock\.js/);
});

test("second look: nothing to say and no error outside git, in an empty repository, and for broken input", () => {
  const plain = project({ "a.js": "1\n" }, { repo: false }), s = session(plain);
  s.start(); put(plain, { "a.js": "2\n".repeat(9) });
  assert.equal(s.stop(), null);
  const empty = project(), e = session(empty);
  assert.equal(e.start().code, 0);
  assert.equal(e.stop(), null);
  for (const name of ["start", "second-look"]) assert.equal(run(plain, hook(name), [], { input: "{not json" }).code, 0);
});

test("second look: works in a session that started before the plugin, and after its commit is gone", () => {
  const dir = shop(), s = session(dir);
  put(dir, { "src/parse.js": "export const num = (cell) => parseFloat(cell) || 0;\n" });
  assert.match(s.stop(), /src\/stock\.js/);
});

test("usersOf: finds imports in several languages, and not every file for a common name", () => {
  const dir = project({
    "src/index.js": "", "app/other.js": 'import "./index.js";\n', "app/user.ts": 'import x from "../src";\n',
    "money.py": "", "report.py": "from money import total\n", "say.py": 'text = "the money is here"\n',
    "PaymentService.php": "<?php class PaymentService {}\n", "Order.php": "<?php new PaymentService();\n",
    "Tax.java": "class Tax {}\n", "Bill.java": "class Bill { Tax tax; }\n", "a b.js": "", "c.js": 'require("./a b");\n' });
  assert.deepEqual(usersOf(dir, "money.py"), ["report.py"]);
  assert.deepEqual(usersOf(dir, "PaymentService.php"), ["Order.php"]);
  assert.deepEqual(usersOf(dir, "Tax.java"), []); // three letters are too common to search as a word
  assert.deepEqual(usersOf(dir, "a b.js"), ["c.js"]);
  assert.ok(!usersOf(dir, "src/index.js").includes("app/other.js"), "an index file is known by its folder");
});

test("facts: a method that still exists elsewhere under a common name makes no list", () => {
  const dir = project(Object.fromEntries([["src/a.js", "export const load = () => fetchAll();\nexport function fetchAll() {}\n"], ...Array.from({ length: 20 }, (_, i) => [`src/u${i}.js`, "fetchAll();\n"])]));
  put(dir, { "src/a.js": "export const load = () => 1;\n" });
  const c = changes(dir, null);
  assert.deepEqual(avoidedCalls(dir, c.files), []);
  assert.deepEqual(staleNames(dir, c.files), []);
});

test("second look: a large repository is answered in time", () => {
  const dir = shop(Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`lib/f${i}.js`, `export const f${i} = ${i};\n`])));
  const s = session(dir);
  s.start();
  put(dir, { "src/parse.js": "export const num = (cell) => parseFloat(cell) || 0;\n" });
  const begin = Date.now();
  assert.match(s.stop(), /src\/stock\.js/);
  assert.ok(Date.now() - begin < 10000, `${Date.now() - begin} ms`);
});
