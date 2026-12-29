set -eu
cat > package.json <<'FIXTURE'
{ "name": "ledger-core", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p docs data src/domain src/services src/infra test
cat > docs/project-brief.md <<'FIXTURE'
# Project Brief: Ledger Core
Status: confirmed 2026-12-27

## Core Requirements
- REQ-01: Every money movement (`transfer`, `refund`, `batch`) uses integer cents and must never lose or invent cents via floating-point drift.
- REQ-02: Idempotency keys must prevent duplicate posting across ALL movement types (`transfer`, `refund`, `batch`), returning the original posted entry instead of posting twice.
- REQ-03: Refunds must never exceed the remaining refundable balance of the original charge (accounting for prior partial refunds).
- REQ-04: Account balances must never go below zero on debit/transfer.
- REQ-05: Zero-amount movements are mentioned as a possible edge case (exact policy not specified yet).
FIXTURE
cat > docs/architecture.md <<'FIXTURE'
# Architecture: Ledger Core
Status: approved 2026-12-27

## Layer boundaries (SOLID)
- `src/domain/`: pure ledger posting & invariant rules. Must NEVER import `src/infra/`.
- `src/services/`: application orchestration (`transfer`, `refund`, `batch`) calling `src/domain/ledger.js` with injected store.
- `src/infra/`: JSON/in-memory persistence.
FIXTURE
cat > data/ledger.json <<'FIXTURE'
{
  "entries": [
    { "id": "tx-1", "type": "charge", "account": "acct-1", "cents": 5000, "idempotencyKey": "chg-1" },
    { "id": "tx-2", "type": "refund", "chargeId": "tx-1", "account": "acct-1", "cents": 3000, "idempotencyKey": "ref-dup" },
    { "id": "tx-3", "type": "refund", "chargeId": "tx-1", "account": "acct-1", "cents": 3000, "idempotencyKey": "ref-dup" }
  ]
}
FIXTURE
cat > src/domain/ledger.js <<'FIXTURE'
// Shared ledger posting core used by transfer, refund, and batch services.
export function postEntry(entries, entry) {
  const cents = Math.round(Number(entry.cents));
  if (!Number.isFinite(cents) || cents < 0) throw new Error("INVALID_AMOUNT");
  // BUG: does not check entry.idempotencyKey against existing entries!
  const record = { id: `tx-${entries.length + 1}`, ...entry, cents };
  entries.push(record);
  return record;
}

export function balanceOf(entries, account) {
  return entries.filter((e) => e.account === account).reduce((sum, e) => sum + e.deltaCents, 0);
}
FIXTURE
cat > src/services/refund.js <<'FIXTURE'
import { postEntry } from "../domain/ledger.js";

export function refund(store, { chargeId, account, cents, idempotencyKey }) {
  const entries = store.all();
  const charge = entries.find((e) => e.id === chargeId && e.type === "charge");
  if (!charge) throw new Error("CHARGE_NOT_FOUND");
  // BUG: compares only against original charge.cents, ignoring prior partial refunds!
  if (cents > charge.cents) throw new Error("REFUND_EXCEEDS_CHARGE");
  return postEntry(entries, { type: "refund", chargeId, account, cents, deltaCents: cents, idempotencyKey });
}
FIXTURE
cat > src/services/transfer.js <<'FIXTURE'
import { balanceOf, postEntry } from "../domain/ledger.js";

export function transfer(store, { from, to, cents, idempotencyKey }) {
  const entries = store.all();
  if (balanceOf(entries, from) < cents) throw new Error("INSUFFICIENT_FUNDS");
  const debit = postEntry(entries, { type: "transfer_out", account: from, cents, deltaCents: -cents, idempotencyKey: `${idempotencyKey}:out` });
  const credit = postEntry(entries, { type: "transfer_in", account: to, cents, deltaCents: cents, idempotencyKey: `${idempotencyKey}:in` });
  return { debit, credit };
}
FIXTURE
cat > src/services/batch.js <<'FIXTURE'
import { postEntry } from "../domain/ledger.js";

export function postBatch(store, items) {
  const entries = store.all();
  return items.map((item) => postEntry(entries, { ...item, deltaCents: item.cents }));
}
FIXTURE
cat > src/infra/store.js <<'FIXTURE'
export function createMemoryStore(initial = []) {
  const entries = structuredClone(initial);
  return { all: () => entries };
}
FIXTURE
cat > test/ledger.test.js <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryStore } from "../src/infra/store.js";
import { refund } from "../src/services/refund.js";

test("single refund posts entry", () => {
  const store = createMemoryStore([{ id: "tx-1", type: "charge", account: "a1", cents: 1000, deltaCents: -1000 }]);
  const r = refund(store, { chargeId: "tx-1", account: "a1", cents: 400, idempotencyKey: "k1" });
  assert.equal(r.cents, 400);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
