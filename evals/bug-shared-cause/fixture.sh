set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/parse.js')"
cat > 'src/parse.js' <<'FIXTURE'
/** Turns a CSV cell into a number. An empty cell is 0. */
export const num = (cell) => parseInt(cell, 10) || 0;

export const rows = (text) => text.trim().split("\n").slice(1).map((l) => l.split(";"));
FIXTURE
mkdir -p "$(dirname 'src/invoice.js')"
cat > 'src/invoice.js' <<'FIXTURE'
import { num, rows } from "./parse.js";

/** Lines: name;quantity;price in cents */
export function invoiceTotal(csv) {
  return rows(csv).reduce((sum, [, quantity, price]) => sum + num(quantity) * num(price), 0);
}
FIXTURE
mkdir -p "$(dirname 'src/stock.js')"
cat > 'src/stock.js' <<'FIXTURE'
import { num, rows } from "./parse.js";

/** Lines: name;quantity */
export function stockLevel(csv, name) {
  return rows(csv).filter(([n]) => n === name).reduce((sum, [, quantity]) => sum + num(quantity), 0);
}
FIXTURE
mkdir -p "$(dirname 'test/invoice.test.js')"
cat > 'test/invoice.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { invoiceTotal } from "../src/invoice.js";

test("adds up the lines", () => {
  assert.equal(invoiceTotal("name;quantity;price\npears;2;300\nplums;;100"), 600);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
