set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/csv.js')"
cat > 'src/csv.js' <<'FIXTURE'
const cell = (value) => {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = `'${text}`; // Excel would run it as a formula
  return /[";\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** The one way we write CSV: semicolons and a byte order mark, because our Excel needs both. */
export const toCsv = (columns, rows) => `\uFEFF${[columns, ...rows].map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`;
FIXTURE
mkdir -p "$(dirname 'src/orders.js')"
cat > 'src/orders.js' <<'FIXTURE'
import { toCsv } from "./csv.js";

export const ordersCsv = (orders) => toCsv(["id", "total"], orders.map((o) => [o.id, o.total]));
FIXTURE
mkdir -p "$(dirname 'test/orders.test.js')"
cat > 'test/orders.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { ordersCsv } from "../src/orders.js";

test("exports orders", () => {
  assert.equal(ordersCsv([{ id: 1, total: 500 }]), "\uFEFFid;total\r\n1;500\r\n");
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
