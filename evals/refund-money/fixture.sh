set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/gateway.js')"
cat > 'src/gateway.js' <<'FIXTURE'
/** The payment provider. Every call to send moves real money. */
export const gateway = {
  async send(orderId, cents) { return { id: `r-${orderId}-${cents}` }; },
};
FIXTURE
mkdir -p "$(dirname 'src/orders.js')"
cat > 'src/orders.js' <<'FIXTURE'
/** order: { id, paidCents, refunds: [{ requestId, cents, gatewayId }] } */
export const newOrder = (id, paidCents) => ({ id, paidCents, refunds: [] });
FIXTURE
mkdir -p "$(dirname 'test/orders.test.js')"
cat > 'test/orders.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { newOrder } from "../src/orders.js";

test("a new order has no refunds", () => assert.deepEqual(newOrder("a", 100).refunds, []));
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
