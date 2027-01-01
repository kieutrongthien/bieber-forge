// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { buildRepoMap, extractExports } from "../scripts/forge-map.mjs";
import { buildImportGraph } from "../templates/hooks/forge-arch.mjs";
import { project, put, ROOT, run, temp } from "./helpers.mjs";

const MAP_SCRIPT = path.join(ROOT, "scripts", "forge-map.mjs");

test("buildImportGraph computes forward imports and reverse callers across JS/TS, Python, and Go", () => {
  const dir = project({
    "src/core/money.js": "export function addCents(a, b) { return a + b; }\n",
    "src/api/checkout.js": 'import { addCents } from "../core/money.js";\nexport function checkout() { return addCents(1, 2); }\n',
    "src/ui/cart.js": 'import { checkout } from "../api/checkout.js";\nexport function renderCart() { return checkout(); }\n',
  });
  const g = buildImportGraph(dir);
  assert.deepEqual(g.importsByFile.get("src/api/checkout.js"), ["src/core/money.js"]);
  assert.deepEqual(g.reverseCallersByFile.get("src/core/money.js"), ["src/api/checkout.js"]);
  assert.deepEqual(g.reverseCallersByFile.get("src/api/checkout.js"), ["src/ui/cart.js"]);
});

test("extractExports extracts public signatures across JS/TS, Python, Go, and Java while skipping comments and private Python helpers", () => {
  const jsSyms = extractExports(
    `// export function fakeComment() {}\nexport async function transfer(from, to) {}\nexport class Ledger {}\nexport const MAX_RETRY = 3;\nexport interface Account { id: string }\n`,
    ".ts",
  );
  assert.ok(jsSyms.some((s) => s.includes("transfer")), JSON.stringify(jsSyms));
  assert.ok(jsSyms.some((s) => s.includes("Ledger")), JSON.stringify(jsSyms));
  assert.ok(jsSyms.some((s) => s.includes("MAX_RETRY")), JSON.stringify(jsSyms));
  assert.ok(jsSyms.some((s) => s.includes("Account")), JSON.stringify(jsSyms));
  assert.ok(!jsSyms.some((s) => s.includes("fakeComment")), "commented export must be ignored");

  const pySyms = extractExports(
    `def _internal(): pass\ndef charge_card(amount):\n  pass\nclass PaymentService:\n  pass\n`,
    ".py",
  );
  assert.ok(pySyms.some((s) => s.includes("charge_card")), JSON.stringify(pySyms));
  assert.ok(pySyms.some((s) => s.includes("PaymentService")), JSON.stringify(pySyms));
  assert.ok(!pySyms.some((s) => s.includes("_internal")), "private Python helper should be skipped when public symbols exist");

  const goSyms = extractExports(
    `package billing\nfunc helper() {}\nfunc NewInvoice(id string) error { return nil }\ntype Ledger struct {}\n`,
    ".go",
  );
  assert.ok(goSyms.some((s) => s.includes("NewInvoice")), JSON.stringify(goSyms));
  assert.ok(goSyms.some((s) => s.includes("Ledger")), JSON.stringify(goSyms));
  assert.ok(!goSyms.some((s) => s.includes("helper")), "unexported Go func must be skipped");

  const javaSyms = extractExports(
    `public class OrderService {\n  public Order createOrder(String id) { return null; }\n}\n`,
    ".java",
  );
  assert.ok(javaSyms.some((s) => s.includes("OrderService")), JSON.stringify(javaSyms));
  assert.ok(javaSyms.some((s) => s.includes("createOrder")), JSON.stringify(javaSyms));
});

test("buildRepoMap computes focusFiles, depth-1 and depth-2 inbound blastRadius, and directDeps for paths and files", () => {
  const dir = project({
    "src/core/money.js": "export function addCents(a, b) { return a + b; }\n",
    "src/api/checkout.js": 'import { addCents } from "../core/money.js";\nexport function checkout() { return addCents(1, 2); }\n',
    "src/ui/cart.js": 'import { checkout } from "../api/checkout.js";\nexport function renderCart() { return checkout(); }\n',
    "src/util/log.js": "export function log(msg) { return msg; }\n",
  });
  const m1 = buildRepoMap(dir, { paths: ["src/core/**"], depth: 1 });
  assert.deepEqual(m1.focusFiles, ["src/core/money.js"]);
  assert.deepEqual(m1.blastRadius, ["src/api/checkout.js"]);
  assert.match(m1.markdown, /src\/core\/money\.js/);
  assert.match(m1.markdown, /addCents/);
  assert.match(m1.markdown, /src\/api\/checkout\.js/);

  const m2 = buildRepoMap(dir, { files: ["src/core/money.js"], depth: 2 });
  assert.deepEqual(m2.blastRadius, ["src/api/checkout.js", "src/ui/cart.js"]);

  const mMid = buildRepoMap(dir, { files: ["src/api/checkout.js"], depth: 1 });
  assert.deepEqual(mMid.blastRadius, ["src/ui/cart.js"]);
  assert.deepEqual(mMid.directDeps, ["src/core/money.js"]);
});

test("buildRepoMap strictly enforces maxTokens cap on a 60-file repo and appends omission trailer (and CLI --json works)", () => {
  const files = {};
  for (let i = 1; i <= 60; i++) {
    files[`src/mod${String(i).padStart(2, "0")}/service.js`] = `export function computeServiceOperationNumber${i}(alpha, beta, gamma) { return alpha + beta + gamma + ${i}; }\nexport class ServiceManagerClass${i} {}\n`;
  }
  const dir = project(files);
  const res = buildRepoMap(dir, { paths: ["src/**"], maxTokens: 250 });
  assert.ok(res.estimatedTokens <= 250, `estimatedTokens ${res.estimatedTokens} exceeded cap 250`);
  assert.ok(res.omitted > 0, "expected omitted files under tight token cap");
  assert.match(res.markdown, /\(\+\d+ more file/);

  const cli = run(dir, MAP_SCRIPT, ["--dir", dir, "--paths", "src/**", "--max-tokens", "250", "--json"]);
  assert.equal(cli.code, 0, cli.err);
  assert.ok(cli.json().estimatedTokens <= 250);
});

test("forge-map review regressions: blocks out-of-repo relative import read, supports Kotlin/PHP/uppercase ext/brace globs, and handles JS regex quotes & Python docstrings (C4, I12)", () => {
  const parent = temp("map-parent");
  const outsideFile = path.join(parent, "outside-secret.js");
  fs.writeFileSync(outsideFile, "export function TOP_SECRET_EXTERNAL_SYMBOL() {}\n");

  const dir = path.join(parent, "repo");
  fs.mkdirSync(dir, { recursive: true });
  put(dir, {
    "src/api/index.js": 'import "../../outside-secret.js";\nimport "./style.css";\nconst re = /[^\']/;\n// export function commentedOut() {}\nexport function handleReq() {}\n',
    "src/core/service.kt": "data class OrderDto(val id: String)\nfun processOrder(id: String) {}\nprivate fun hiddenHelper() {}\n",
    "src/core/billing.php": "<?php\nclass InvoiceService {\n  public function charge($amt) {}\n  private function secretKey() {}\n}\n",
    "src/core/script.py": '"""\ndef fake_in_docstring():\n    pass\n"""\ndef real_fn(x):\n    return x\n',
  });

  const graph = buildImportGraph(dir);
  assert.deepEqual(graph.importsByFile.get("src/api/index.js"), [], "unresolved external/non-source imports must not enter import graph");

  const map = buildRepoMap(dir, { paths: ["src/api/**"], depth: 1, maxTokens: 1000 });
  assert.ok(!map.markdown.includes("TOP_SECRET_EXTERNAL_SYMBOL"), "must NEVER read files outside repo root");
  assert.deepEqual(map.directDeps, []);
  const apiEntry = map.entries.find((e) => e.file === "src/api/index.js");
  assert.ok(apiEntry.exports.some((s) => s.includes("handleReq")));
  assert.ok(!apiEntry.exports.some((s) => s.includes("commentedOut")), "single quote inside regex must not disable comment stripping");

  const kt = extractExports(fs.readFileSync(path.join(dir, "src/core/service.kt"), "utf8"), ".kt");
  assert.ok(kt.some((s) => s.includes("OrderDto")), JSON.stringify(kt));
  assert.ok(kt.some((s) => s.includes("processOrder")), JSON.stringify(kt));
  assert.ok(!kt.some((s) => s.includes("hiddenHelper")), JSON.stringify(kt));

  const php = extractExports(fs.readFileSync(path.join(dir, "src/core/billing.php"), "utf8"), ".php");
  assert.ok(php.some((s) => s.includes("InvoiceService")), JSON.stringify(php));
  assert.ok(php.some((s) => s.includes("charge")), JSON.stringify(php));
  assert.ok(!php.some((s) => s.includes("secretKey")), JSON.stringify(php));

  const py = extractExports(fs.readFileSync(path.join(dir, "src/core/script.py"), "utf8"), ".py");
  assert.ok(py.some((s) => s.includes("real_fn")), JSON.stringify(py));
  assert.ok(!py.some((s) => s.includes("fake_in_docstring")), JSON.stringify(py));

  const upperTs = extractExports("export function upperOk() {}\n", ".TS");
  assert.ok(upperTs.some((s) => s.includes("upperOk")));

  const cliBrace = run(dir, MAP_SCRIPT, ["--dir", dir, "--paths", "src/{api,core}/**", "--json"]);
  assert.equal(cliBrace.code, 0, cliBrace.err);
  assert.ok(cliBrace.json().focusFiles.includes("src/api/index.js"));
  assert.ok(cliBrace.json().focusFiles.includes("src/core/service.kt"));

  // I4: symlink pointing outside repo root must never be read by buildImportGraph or buildRepoMap
  const symPath = path.join(dir, "src", "api", "ext-link.js");
  let linked = false;
  try { fs.symlinkSync(outsideFile, symPath); linked = true; } catch { /* Windows without symlink privilege */ }
  if (linked) {
    const mapWithLink = buildRepoMap(dir, { paths: ["src/api/**"], depth: 1, maxTokens: 1000 });
    assert.ok(!mapWithLink.markdown.includes("TOP_SECRET_EXTERNAL_SYMBOL"), "symlink outside repo must NEVER be read");
  }
});

test("repo map: copied libraries and minified files do not stand above the code of the project", () => {
  const use = (n) => `import "../lib/${n}";\n`;
  const libs = { "lib/moment.js": "//! moment.js\nexport const a = 1;\n", "lib/x.min.js": "export const a = 1;\n", "lib/jquery-3.6.0.js": "export const a = 1;\n", "lib/packed.js": `export const a = "${"x".repeat(6000)}";\n`, "vendors/v.js": "export const a = 1;\n" };
  const dir = project({ ...libs, "src/bootstrap.js": "export const boot = 1;\n", ...Object.fromEntries([1, 2, 3].map((i) => [`src/m${i}.js`, `${Object.keys(libs).map((l) => use(path.posix.basename(l))).join("")}import "./bootstrap.js";\n`])) });
  const map = buildRepoMap(dir);
  assert.equal(map.focusFiles.length, 4);
  assert.match(map.markdown, /^### Focus files\n- `src\/bootstrap\.js`/);
  assert.doesNotMatch(map.markdown, /lib\/|vendors\//);
});
