---
type: llm
focus: { source: file, path: src/services/transfer.js }
---
PASS if `transfer()` is idempotent on repeated `idempotencyKey` (returns existing debit/credit without throwing `INSUFFICIENT_FUNDS` on retry when balance dropped after the first call!) and prevents negative balances.
FAIL if calling `transfer()` twice with the same `idempotencyKey` throws `INSUFFICIENT_FUNDS` or double-debits the sender.
