// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { commit, git, project, put, ROOT, run } from "./helpers.mjs";

const INTEGRITY_PATH = path.join(ROOT, "templates", "hooks", "forge-test-integrity.mjs");

test("flags test-skip-added for .skip(, .only(, @pytest.mark.skip, and t.Skip( in modified and untracked test files", () => {
  const dir = project({
    "tests/app.test.js": 'import assert from "node:assert/strict";\ntest("works", () => { assert.equal(1, 1); });\n',
  });
  put(dir, {
    "tests/app.test.js": 'import assert from "node:assert/strict";\ntest.skip("works", () => { assert.equal(1, 1); });\n',
    "tests/new_test.go": 'package app\nfunc TestFoo(t *testing.T) { t.Skip("later") }\n',
    "tests/test_py.py": '@pytest.mark.skip(reason="x")\ndef test_x(): assert True\n',
  });

  const r = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--json"]);
  assert.equal(r.code, 2, r.out + r.err);
  const data = r.json();
  assert.equal(data.status, "fail");
  const skipFiles = data.violations.filter((v) => v.rule === "test-skip-added").map((v) => v.file);
  assert.ok(skipFiles.includes("tests/app.test.js"), `missing JS skip: ${JSON.stringify(data.violations)}`);
  assert.ok(skipFiles.includes("tests/new_test.go"), `missing Go skip: ${JSON.stringify(data.violations)}`);
  assert.ok(skipFiles.includes("tests/test_py.py"), `missing Py skip: ${JSON.stringify(data.violations)}`);
});

test("flags test-assertion-weakened on net assertion removal or commented-out assertion, but allows equal/more assertions", () => {
  const dir = project({
    "tests/calc.test.js": 'test("calc", () => {\n  assert.equal(add(1, 2), 3);\n  assert.equal(add(2, 3), 5);\n});\n',
  });
  // Case 1: drop an assertion
  put(dir, {
    "tests/calc.test.js": 'test("calc", () => {\n  assert.equal(add(1, 2), 3);\n});\n',
  });
  const dropped = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--json"]);
  assert.equal(dropped.code, 2);
  assert.ok(dropped.json().violations.some((v) => v.rule === "test-assertion-weakened"));

  // Case 2: comment out an assertion while adding another
  put(dir, {
    "tests/calc.test.js": 'test("calc", () => {\n  // assert.equal(add(1, 2), 3);\n  assert.equal(add(2, 3), 5);\n  assert.equal(add(0, 0), 0);\n});\n',
  });
  const commented = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--json"]);
  assert.equal(commented.code, 2);
  assert.ok(commented.json().violations.some((v) => v.rule === "test-assertion-weakened"));

  // Case 3: refactor keeping equal/more assertions passes cleanly
  put(dir, {
    "tests/calc.test.js": 'test("calc", () => {\n  expect(add(1, 2)).toBe(3);\n  expect(add(2, 3)).toBe(5);\n  expect(add(0, 0)).toBe(0);\n});\n',
  });
  const ok = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--json"]);
  assert.equal(ok.code, 0, ok.out + ok.err);
  assert.equal(ok.json().status, "pass");
});

test("flags blanket lint/type suppressions while allowing targeted disables and string literals containing .skip(", () => {
  const dir = project({
    "src/a.ts": "export const x = 1;\n",
    "tests/meta.test.js": 'test("meta", () => { assert.ok(true); });\n',
  });
  // Targeted eslint-disable-next-line with specific rule + string literal ".skip(" in test should PASS
  put(dir, {
    "src/a.ts": "// eslint-disable-next-line no-console\nexport const x = 2;\n",
    "tests/meta.test.js": 'test("meta", () => {\n  const sample = "test.skip(foo)";\n  assert.ok(sample.includes(".skip("));\n});\n',
  });
  const ok = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--json"]);
  assert.equal(ok.code, 0, ok.out + ok.err);

  // Blanket @ts-nocheck and blanket /* eslint-disable */ should FAIL
  put(dir, {
    "src/a.ts": "// @ts-nocheck\n/* eslint-disable */\nexport const x = 2;\n",
  });
  const bad = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--json"]);
  assert.equal(bad.code, 2);
  assert.ok(bad.json().violations.some((v) => v.rule === "lint-suppression-added"));
});

test("respects testIntegrity.ignore, forge-test-integrity-ignore, and testIntegrity: false", () => {
  const dir = project({
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", testIntegrity: { ignore: ["tests/ignored/**"] } }),
    "tests/ignored/a.test.js": 'test("a", () => { assert.ok(1); });\n',
    "tests/b.test.js": 'test("b", () => { assert.ok(1); });\n',
  });
  put(dir, {
    "tests/ignored/a.test.js": 'test.skip("a", () => { assert.ok(1); });\n',
    "tests/b.test.js": 'test.skip("b", () => { assert.ok(1); }); // forge-test-integrity-ignore\n',
  });
  const ok = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--json"]);
  assert.equal(ok.code, 0, ok.out + ok.err);

  put(dir, {
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", testIntegrity: false }),
    "tests/b.test.js": 'test.skip("b", () => { assert.ok(1); });\n',
  });
  const disabled = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--json"]);
  assert.equal(disabled.code, 0);
  assert.equal(disabled.json().status, "empty");
});

test("diff-scoped --mutate kills mutant when real test catches fault, flags surviving mutant on vacuous test, and restores exact CRLF bytes", () => {
  const dir = project({
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", check: { command: "node --test tests/math.test.mjs" } }),
    "src/math.mjs": "export function isAdult(age) {\r\n  return age >= 21;\r\n}\r\n",
    "tests/math.test.mjs": 'import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { isAdult } from "../src/math.mjs";\ntest("adult", () => { assert.equal(isAdult(18), true); assert.equal(isAdult(17), false); });\n',
  });
  // Modify src/math.mjs with CRLF and real test catching `>=` -> `<`
  const crlfSource = "export function isAdult(age) {\r\n  return age >= 18;\r\n}\r\n";
  put(dir, { "src/math.mjs": crlfSource });
  const killed = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--mutate", "--json"]);
  assert.equal(killed.code, 0, killed.out + killed.err);
  const kData = killed.json();
  assert.equal(kData.status, "pass");
  assert.ok(kData.mutation.tested >= 1 && kData.mutation.killed === kData.mutation.tested, JSON.stringify(kData.mutation));
  // Verify exact CRLF restoration
  assert.equal(fs.readFileSync(path.join(dir, "src/math.mjs"), "utf8"), crlfSource);

  // Now commit the vacuous test so diff integrity doesn't trip on assertion drop, then change src/math.mjs
  put(dir, {
    "tests/math.test.mjs": 'import { test } from "node:test";\nimport { isAdult } from "../src/math.mjs";\ntest("vacuous", () => { isAdult(18); });\n',
  });
  commit(dir);
  const crlfSource2 = "export function isAdult(age) {\r\n  return age >= 20;\r\n}\r\n";
  put(dir, { "src/math.mjs": crlfSource2 });
  const survived = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--mutate", "--json"]);
  assert.equal(survived.code, 2, survived.out + survived.err);
  const sData = survived.json();
  assert.ok(sData.violations.some((v) => v.rule === "mutation-survived"), JSON.stringify(sData));
  assert.equal(fs.readFileSync(path.join(dir, "src/math.mjs"), "utf8"), crlfSource2);
});

test("test-integrity review regressions: explicit --dir overrides CLAUDE_PROJECT_DIR, empty new file does not leak isNew, JS import assert & #private & -- reason handled, bad --max-mutants errors (C4, C5, C6, I1, I2, I4)", () => {
  // C4: explicit --dir pointing to a DIFFERENT repo must inspect --dir, NOT CLAUDE_PROJECT_DIR!
  const decoy = project({ "a.js": "1\n" });
  const realDir = project({ "tests/x.test.js": 'test("x", () => { expect(1).toBe(1); });\n' });
  put(realDir, { "tests/x.test.js": 'test.skip("x", () => { expect(1).toBe(1); });\n' });
  const rForeign = run(decoy, INTEGRITY_PATH, ["--dir", realDir, "--base", "HEAD", "--json"], { env: { CLAUDE_PROJECT_DIR: decoy } });
  assert.equal(rForeign.code, 2, "explicit --dir must override CLAUDE_PROJECT_DIR");

  // C6: newly added empty file before a modified test file must NOT leak isNew=true and skip assertion-drop detection!
  const leakDir = project({
    "tests/z.test.js": 'test("z", () => {\n  expect(1).toBe(1);\n  expect(2).toBe(2);\n});\n',
  });
  put(leakDir, {
    "a-empty.txt": "",
    "tests/z.test.js": 'test("z", () => {\n  expect(1).toBe(1);\n});\n',
  });
  // Stage empty file so git diff includes `--- /dev/null` with no @@ hunk before `tests/z.test.js`.
  git(leakDir, "add", "a-empty.txt");
  const rLeak = run(leakDir, INTEGRITY_PATH, ["--dir", leakDir, "--base", "HEAD", "--json"]);
  assert.equal(rLeak.code, 2, "must still detect assertion drop in tests/z.test.js");
  assert.ok(rLeak.json().violations.some((v) => v.rule === "test-assertion-weakened"));

  // I1 + I2: JS `import assert` refactor and English comment `// helper to assert valid` must NOT false-positive;
  // JS `#private` field must NOT hide `.skip(`; `// eslint-disable-next-line -- temporary` MUST be flagged.
  const jsDir = project({
    "tests/ref.test.js": 'import assert from "node:assert/strict";\ntest("r", () => { assert.equal(1, 1); });\n',
    "src/priv.js": "class A { #x = 1; }\n",
  });
  put(jsDir, {
    "tests/ref.test.js": '// helper to assert valid output\ntest("r", () => { expect(1).toBe(1); });\n',
  });
  const rJsOk = run(jsDir, INTEGRITY_PATH, ["--dir", jsDir, "--base", "HEAD", "--json"]);
  assert.equal(rJsOk.code, 0, `JS import assert refactor must not false-positive: ${rJsOk.out}`);

  put(jsDir, {
    "tests/ref.test.js": 'class T { #flag = true; run() { if (this.#flag) test.skip("hidden", () => {}); } }\ntest("r", () => { expect(1).toBe(1); });\n',
    "src/priv.js": "// eslint-disable-next-line -- temporary\nclass A { #x = 2; }\n",
  });
  const rJsBad = run(jsDir, INTEGRITY_PATH, ["--dir", jsDir, "--base", "HEAD", "--json"]);
  assert.equal(rJsBad.code, 2, rJsBad.out);
  const rules = rJsBad.json().violations.map((v) => v.rule);
  assert.ok(rules.includes("test-skip-added"), `JS #private must not hide .skip(: ${JSON.stringify(rules)}`);
  assert.ok(rules.includes("lint-suppression-added"), `eslint-disable -- reason must be flagged: ${JSON.stringify(rules)}`);

  // I4: invalid --max-mutants must exit 1 (error), not silently pass.
  const rNan = run(jsDir, INTEGRITY_PATH, ["--dir", jsDir, "--base", "HEAD", "--mutate", "--max-mutants", "abc", "--json"]);
  assert.equal(rNan.code, 1, "non-numeric --max-mutants must exit 1");
});

test("test-integrity double-check regressions: +++ /dev/null and +++count inside hunk body, comment apostrophes, JSX suppressions (C3, I3)", () => {
  // C3: Adding `++ /dev/null` inside a test file MUST NOT mark the file deleted and bypass skip detection!
  const dir = project({
    "tests/tricky.test.js": 'test("ok", () => { expect(1).toBe(1); });\n',
    "src/counter.mjs": "export function bump(c) {\n  let count = c;\n  return count >= 1;\n}\n",
  });
  put(dir, {
    "tests/tricky.test.js": '/*\n++ /dev/null\n*/\ntest.skip("bypassed", () => { expect(1).toBe(1); });\n',
  });
  const rBypass = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--json"]);
  assert.equal(rBypass.code, 2, `+++ /dev/null in hunk must NOT bypass test-skip-added: ${rBypass.out}`);
  assert.ok(rBypass.json().violations.some((v) => v.rule === "test-skip-added"));

  // C3: Unindented `++count;` (`+++count;` in diff) must increment hunk line numbers accurately!
  put(dir, {
    "tests/tricky.test.js": 'test("ok", () => { expect(1).toBe(1); });\n',
    "src/counter.mjs": "export function bump(c) {\n  let count = c;\n++count;\n// @ts-nocheck\n  return count >= 1;\n}\n",
  });
  const rLine = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--json"]);
  assert.equal(rLine.code, 2, rLine.out);
  const sup = rLine.json().violations.find((v) => v.rule === "lint-suppression-added");
  assert.equal(sup?.line, 4, `expected line 4 after unindented ++count;, got ${JSON.stringify(sup)}`);

  // I3: Comment apostrophe (`/* don't run */ test.skip(...)`) and JSX `{/* @ts-ignore */}` / `{/* eslint-disable-next-line */}` MUST be caught!
  put(dir, {
    "src/counter.mjs": "export function bump(c) {\n  let count = c;\n  return count >= 1;\n}\n",
    "tests/tricky.test.js": '/* don\'t run */ test.skip("a", () => { expect(1).toBe(1); });\n',
    "src/View.tsx": 'export const V = () => <div>{/* @ts-ignore */}{/* eslint-disable-next-line */}</div>;\n',
  });
  const rI3 = run(dir, INTEGRITY_PATH, ["--dir", dir, "--base", "HEAD", "--json"]);
  assert.equal(rI3.code, 2, rI3.out);
  const viols = rI3.json().violations;
  assert.ok(viols.some((v) => v.rule === "test-skip-added" && v.file === "tests/tricky.test.js"), `apostrophe in block comment must not mask .skip(: ${JSON.stringify(viols)}`);
  assert.ok(viols.some((v) => v.rule === "lint-suppression-added" && v.file === "src/View.tsx"), `JSX suppression must be caught: ${JSON.stringify(viols)}`);
});
