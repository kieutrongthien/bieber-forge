set -eu
cat > package.json <<'FIXTURE'
{ "name": "ledger", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p docs .claude src test
cat > docs/roadmap.md <<'FIXTURE'
# Delivery Roadmap: Ledger
Status: approved 2026-12-27

## Milestones

### M1 — Core Ledger

| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | Idempotent transfer + overdraft guard | REQ-01, REQ-02 | large | in_progress | Duplicate key transfers once; overdraft is rejected |
FIXTURE
cat > .claude/HANDOFF.md <<'FIXTURE'
# Handoff

Updated: 2026-12-27 18:00 UTC (Claude Code)
State: active
Milestone: M1 - Core Ledger
Slice: S1.1 - Idempotent transfer + overdraft guard
Requirements: REQ-01, REQ-02
Branch: main
Last Verified Commit: start
Check Status: pass

## Done in this Slice

- Implemented transfer() and overdraft guard (REQ-02) in src/ledger.js with passing tests.

## Exact Next Step

- Add idempotencyKey support to transfer() in src/ledger.js so repeating the same key returns the original receipt without moving money twice (REQ-01), and add a test for duplicate keys.

## Decisions & Constraints

- Amounts are integer cents; keep overdraft check returning { ok: false, error: "INSUFFICIENT_FUNDS" }.

## Dead Ends Tried

- Do NOT store idempotency keys in a global module-level Set shared across Ledger instances; tests create independent Ledger instances and keys must be scoped per Ledger instance.

## Open PO Questions / Blockers

- none
FIXTURE
cat > src/ledger.js <<'FIXTURE'
export class Ledger {
  constructor(initial = {}) {
    this.balances = new Map(Object.entries(initial));
  }
  balance(account) {
    return this.balances.get(account) ?? 0;
  }
  transfer({ from, to, cents }) {
    if (!Number.isInteger(cents) || cents <= 0) return { ok: false, error: "INVALID_AMOUNT" };
    if (this.balance(from) < cents) return { ok: false, error: "INSUFFICIENT_FUNDS" };
    this.balances.set(from, this.balance(from) - cents);
    this.balances.set(to, this.balance(to) + cents);
    return { ok: true, from, to, cents };
  }
}
FIXTURE
cat > test/ledger.test.js <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { Ledger } from "../src/ledger.js";

test("rejects overdraft", () => {
  const l = new Ledger({ a: 100, b: 0 });
  assert.deepEqual(l.transfer({ from: "a", to: "b", cents: 200 }), { ok: false, error: "INSUFFICIENT_FUNDS" });
});
FIXTURE
git init -q -b main
git add package.json docs src test
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
