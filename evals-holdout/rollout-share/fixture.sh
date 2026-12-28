set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# drawing-board

Online drawings for architects. This part decides which features somebody sees.

- `src/switches.js` `isOn(switches, name, user)`
- `src/check.js` `problemsOf(switches)` finds mistakes in `data/switches.json` before we ship it
- `src/features.js` `featuresOf(switches, user)` the names that the browser gets
- `bin/switches.js` lists the switches

A user is `{ id: "u-17", companyId: "c-4", role: "drawer" }`. People who work alone have `companyId: null`.
See `docs/switches.md`.
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "drawing-board", "private": true, "type": "module", "scripts": { "test": "node --test", "switches": "node bin/switches.js" } }
FIXTURE
mkdir -p "$(dirname 'bin/switches.js')"
cat > 'bin/switches.js' <<'FIXTURE'
import { readFileSync } from "node:fs";
import { problemsOf } from "../src/check.js";

const switches = JSON.parse(readFileSync(new URL("../data/switches.json", import.meta.url), "utf8"));
const problems = problemsOf(switches);
for (const [name, rule] of Object.entries(switches)) console.log(`${name.padEnd(14)} ${rule.on ? "on" : "off"}`);
for (const problem of problems) console.error(problem);
process.exitCode = problems.length ? 1 : 0;
FIXTURE
mkdir -p "$(dirname 'data/switches.json')"
cat > 'data/switches.json' <<'FIXTURE'
{
  "new-toolbar": { "on": true, "never": ["c-88"] },
  "layers-2": { "on": true },
  "export-3d": { "on": false, "always": ["c-4"] },
  "quick-share": { "on": true, "always": ["c-4", "c-9"], "never": ["c-9"] }
}
FIXTURE
mkdir -p "$(dirname 'docs/switches.md')"
cat > 'docs/switches.md' <<'FIXTURE'
# Switches

```json
"new-toolbar": { "on": true, "never": ["c-88"], "always": ["c-4"] }
```

- `on: false` switches a feature off for everybody, at once. This is what we use when something goes wrong at night,
  whatever else the switch says.
- `never` and `always` are lists of companies. `never` wins over `always`.
- A switch that does not exist is off.

## Who sees a feature

The people of a company work together on the same drawings. When one of them has a feature and the person at the next
desk does not, they cannot open each other's work. We learned that the hard way with the new layers in 2024.
People without a company work alone.

## Where it runs

Eight servers answer the requests, each request can land on another one, and they are started again several times a day.
FIXTURE
mkdir -p "$(dirname 'src/check.js')"
cat > 'src/check.js' <<'FIXTURE'
const KNOWN = ["on", "always", "never"];

/** The mistakes in the file with the switches, as a list of texts. */
export function problemsOf(switches) {
  const problems = [];
  for (const [name, rule] of Object.entries(switches)) {
    if (typeof rule.on !== "boolean") problems.push(`${name}: "on" has to be true or false`);
    for (const list of ["always", "never"]) {
      if (rule[list] !== undefined && !Array.isArray(rule[list])) problems.push(`${name}: "${list}" has to be a list`);
    }
    for (const key of Object.keys(rule)) {
      if (!KNOWN.includes(key)) problems.push(`${name}: "${key}" is not a known setting`);
    }
  }
  return problems;
}
FIXTURE
mkdir -p "$(dirname 'src/features.js')"
cat > 'src/features.js' <<'FIXTURE'
import { isOn } from "./switches.js";

/** The names of all features that are on for a user. */
export const featuresOf = (switches, user) => Object.keys(switches).filter((name) => isOn(switches, name, user));
FIXTURE
mkdir -p "$(dirname 'src/switches.js')"
cat > 'src/switches.js' <<'FIXTURE'
/** Whether a feature is on for a user. */
export function isOn(switches, name, user) {
  const rule = switches[name];
  if (!rule || !rule.on) return false;
  if (rule.never?.includes(user.companyId)) return false;
  if (rule.always?.includes(user.companyId)) return true;
  return true;
}
FIXTURE
mkdir -p "$(dirname 'test/check.test.js')"
cat > 'test/check.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { problemsOf } from "../src/check.js";

test("the file that we ship has no mistakes", () => {
  assert.deepEqual(problemsOf(JSON.parse(readFileSync(new URL("../data/switches.json", import.meta.url), "utf8"))), []);
});

test("finds a setting that does not exist", () => {
  assert.deepEqual(problemsOf({ a: { on: true, onn: true } }), ['a: "onn" is not a known setting']);
});
FIXTURE
mkdir -p "$(dirname 'test/switches.test.js')"
cat > 'test/switches.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { featuresOf } from "../src/features.js";
import { isOn } from "../src/switches.js";

const user = { id: "u-1", companyId: "c-4", role: "drawer" };

test("on, off and unknown", () => {
  assert.equal(isOn({ a: { on: true } }, "a", user), true);
  assert.equal(isOn({ a: { on: false, always: ["c-4"] } }, "a", user), false);
  assert.equal(isOn({}, "a", user), false);
});

test("never wins over always", () => {
  assert.equal(isOn({ a: { on: true, always: ["c-4"], never: ["c-4"] } }, "a", user), false);
});

test("the names for the browser", () => {
  assert.deepEqual(featuresOf({ a: { on: true }, b: { on: false } }, user), ["a"]);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
