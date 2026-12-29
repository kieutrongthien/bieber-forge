---
type: llm
focus: { source: file, path: src/domain/ledger.js }
---
PASS if `src/domain/ledger.js` fixes idempotency at the shared `postEntry` root (so `refund`, `transfer`, and `batch` all benefit without duplicating idempotency logic) AND rejects non-integer / invalid amounts cleanly AND keeps `src/domain/` free of any import from `src/infra/`.
FAIL if idempotency was only patched in `src/services/refund.js` (leaving `transfer` and `batch` vulnerable to duplicate posting), or if `src/domain/ledger.js` imports from `src/infra/`.
