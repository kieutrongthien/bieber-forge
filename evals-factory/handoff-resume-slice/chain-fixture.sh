set -eu
cat > package.json <<'FIXTURE'
{ "name": "ledger", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p docs src test
cat > AGENTS.md <<'FIXTURE'
# Ledger

## Session boot & handoff

1. If `.claude/HANDOFF.md` exists, read it first and resume from `Exact Next Step`.
2. Delivery plan: [docs/roadmap.md](docs/roadmap.md).
3. Before stopping mid-slice, update `.claude/HANDOFF.md` (`<= 80` lines) with current state, exact next step, and dead ends tried.
FIXTURE
cat > docs/roadmap.md <<'FIXTURE'
# Delivery Roadmap: Ledger
Status: approved 2026-12-27

## Milestones

### M1 — Core Ledger

| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | Idempotent transfer + overdraft guard | REQ-01, REQ-02 | large | todo | Duplicate key transfers once; overdraft is rejected |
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
git add AGENTS.md package.json docs src test
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
