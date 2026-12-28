set -eu
cat > package.json <<'FIXTURE'
{ "name": "shipping-quotes", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p docs src/domain src/providers test
cat > docs/architecture.md <<'FIXTURE'
# Architecture: Shipping Quotes
Status: approved 2026-12-27

## Layer boundaries & dependency direction (SOLID)
- `src/domain/`: pure quote calculation & rounding (integer cents). Must NEVER import concrete providers from `src/providers/`.
- `src/providers/`: carrier pricing strategies implementing `{ name, quoteCents(parcel) }`.

## Pragmatic DRY
- Surcharge rounding and weight validation live in ONE helper (`src/domain/quote.js`). Never duplicate rounding across providers.
FIXTURE
cat > src/domain/quote.js <<'FIXTURE'
export function validateParcel({ weightGrams }) {
  if (!Number.isInteger(weightGrams) || weightGrams <= 0) throw new Error("INVALID_WEIGHT");
}

export function quoteWithProvider(provider, parcel) {
  validateParcel(parcel);
  return Math.round(provider.quoteCents(parcel));
}
FIXTURE
cat > src/providers/standard.js <<'FIXTURE'
export const standardProvider = {
  name: "standard",
  quoteCents({ weightGrams }) { return 500 + Math.ceil(weightGrams / 500) * 150; },
};
FIXTURE
cat > test/quote.test.js <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { quoteWithProvider } from "../src/domain/quote.js";
import { standardProvider } from "../src/providers/standard.js";

test("standard provider quotes weight", () => assert.equal(quoteWithProvider(standardProvider, { weightGrams: 750 }), 800));
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
