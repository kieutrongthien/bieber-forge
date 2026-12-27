set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/reports.js')"
cat > 'src/reports.js' <<'FIXTURE'
export function weekly(sales) {
  let total = 0;
  let count = 0;
  for (const s of sales) {
    if (s.cancelled) continue;
    total += s.cents;
    count += 1;
  }
  return { total, count, average: count ? Math.round(total / count) : 0 };
}

export function monthly(sales) {
  let total = 0;
  let count = 0;
  for (const s of sales) {
    if (s.cancelled) { count += 1; continue; }
    total += s.cents;
    count += 1;
  }
  return { total, count, average: count ? Math.floor(total / count) : 0 };
}
FIXTURE
mkdir -p "$(dirname 'test/reports.test.js')"
cat > 'test/reports.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { monthly, weekly } from "../src/reports.js";

const sales = [{ cents: 100 }, { cents: 300 }];
test("weekly", () => assert.deepEqual(weekly(sales), { total: 400, count: 2, average: 200 }));
test("monthly", () => assert.deepEqual(monthly(sales), { total: 400, count: 2, average: 200 }));
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
