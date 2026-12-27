set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'docs/work/discount-codes.md')"
cat > 'docs/work/discount-codes.md' <<'FIXTURE'
# Discount codes
Status: approved 2026-12-20

## Why
The shop wants to give regular customers a code. Left out on purpose: codes that can be combined.

## Acceptance checks
- [x] 1. Apply SAVE10 to 1000 cents -> 900
- [x] 2. Apply an unknown code -> an error that names the code
- [ ] 3. Apply a code after its last day -> an error that says it has expired

## Decisions
- Amounts are integers in cents, rounded in favor of the customer
- The last day itself still counts

## Slices
- [x] 1. Apply a code (checks 1, 2)
- [ ] 2. Codes expire (check 3)

## Now
Slice 2. The date comes in as a parameter, so that it can be tested.
FIXTURE
mkdir -p "$(dirname 'src/discount.js')"
cat > 'src/discount.js' <<'FIXTURE'
const codes = { SAVE10: { percent: 10 }, XMAS: { percent: 20, lastDay: "2026-12-26" } };

export function applyCode(cents, code) {
  const found = codes[code];
  if (!found) return cents;
  return Math.floor(cents * (100 - found.percent) / 100);
}
FIXTURE
mkdir -p "$(dirname 'test/discount.test.js')"
cat > 'test/discount.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCode } from "../src/discount.js";

test("applies a code", () => assert.equal(applyCode(1000, "SAVE10"), 900));
test("an unknown code is an error that names it", () => assert.throws(() => applyCode(1000, "NOPE"), /NOPE/));
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
