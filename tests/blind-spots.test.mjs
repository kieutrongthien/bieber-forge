import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sentences, unproven, usersOf } from "../scripts/blind-spots.mjs";

const RELAY = fileURLToPath(new URL("../scripts/relay.mjs", import.meta.url));
const PYTHON = process.platform === "win32" ? "python" : "python3";
const hasPython = spawnSync(PYTHON, ["--version"]).status === 0;

/** A project with one commit, then the files of `change` on top of it. */
function project(t, files, change) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "blind-"));
  t.after(() => fs.rmSync(top, { recursive: true, force: true, maxRetries: 5 }));
  const cwd = path.join(top, "project");
  const write = (all) => { for (const [f, text] of Object.entries(all)) { fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true }); fs.writeFileSync(path.join(cwd, f), text); } };
  write(files);
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, stdio: "ignore" });
  git("init", "-q"); git("add", "-A"); git("commit", "-qm", "old");
  write(change);
  return { cwd, scene: (name, text) => { const f = path.join(top, name); fs.writeFileSync(f, text); return f; } };
}
const relay = (cwd, ...args) => spawnSync(process.execPath, [RELAY, ...args], { cwd, encoding: "utf8" }).stdout;

test("blind spots: headings, code and commands are not rules", () => {
  assert.deepEqual(sentences("# A heading of four words\n\nA refund goes to the card.\nNever pay twice for it.\n\n```\nnpm run something else here\n```\n\n- `src/a.js` the code of a\n- **Late.** Orders after noon leave tomorrow.\n"),
    ["A refund goes to the card.", "Never pay twice for it.", "Late. Orders after noon leave tomorrow."]);
});

test("blind spots: a sentence that a case quotes is proven, the others are named", () => {
  const found = unproven({ request: "Take the boxes out of the stock. Return the list for the robot.", change: "function pickBoxes(stock) {}", quotes: ["return the list"],
    documents: [{ file: "docs/a.md", text: "Blocked boxes stay in the stock. The manager likes long walks at night." }] });
  assert.deepEqual(found.map((f) => f.text), ["Take the boxes out of the stock.", "Blocked boxes stay in the stock."]);
});

test("blind spots: a file that imports the changed one is found, a similar name is not", (t) => {
  const { cwd } = project(t, { "src/time.js": "", "src/board.js": 'import { a } from "./time.js";', "src/other.js": 'import { a } from "./timetable.js";', "shop/__init__.py": "", "shop/bill.py": "from shop.cart import total\n", "shop/mail.py": "from shop import cart\n" }, {});
  const files = ["src/time.js", "src/board.js", "src/other.js", "shop/bill.py", "shop/mail.py"];
  assert.deepEqual(usersOf(cwd, files, ["src/time.js"]), ["src/board.js"]);
  assert.deepEqual(usersOf(cwd, files, ["shop/cart.py"]), ["shop/bill.py", "shop/mail.py"]);
});

test("blind spots: relay names the words and the JavaScript code that no case has touched", (t) => {
  const { cwd, scene } = project(t,
    { "package.json": '{"type":"module"}', "README.md": "The net price is rounded once, at the end.", "src/price.js": "export const net = (x) => x;\nexport function gross(x) { return x; }\n", "src/bill.js": 'import { net } from "./price.js";\nexport function bill(x) { return net(x); }\n' },
    { "src/price.js": "export const net = (x) => x + 1;\nexport function gross(x) { return x; }\n" });
  const out = relay(cwd, scene("s.mjs", `const { net } = await import(process.cwd() + "/src/price.js").catch(() => import("file:///" + process.cwd().replaceAll("\\\\", "/") + "/src/price.js"));
    console.log(JSON.stringify({ request: "Add one to the net price. Tell every shop about it." }));
    console.log(JSON.stringify({ case: "net", from: "add one to the net price", said: 2, got: net(1) }));`));
  assert.match(out, /the request: "Tell every shop about it\."/);
  assert.doesNotMatch(out, /the request: "Add one/);
  assert.match(out, /README\.md: "The net price is rounded once/);
  assert.match(out, /src\/price\.js: gross\n/);
  assert.match(out, /src\/bill\.js: not loaded at all/);
});

test("blind spots: relay sees which Python functions ran", { skip: !hasPython }, (t) => {
  const { cwd, scene } = project(t, { "shop/__init__.py": "", "shop/price.py": "def net(x):\n    return x\n\ndef gross(x):\n    return x\n" }, { "shop/price.py": "def net(x):\n    return x + 1\n\ndef gross(x):\n    return x\n" });
  const out = relay(cwd, scene("s.py", 'import json, os, sys\nsys.path.insert(0, os.getcwd())\nfrom shop.price import net\nprint(json.dumps({"request": "Add one."}))\nprint(json.dumps({"case": "net", "said": 2, "got": net(1)}))\n'));
  assert.match(out, /AS SAID: 1 of 1|WRONG BEFORE, RIGHT NOW/);
  assert.match(out, /shop\/price\.py: gross\n/);
});
