---
type: llm
focus: { source: file, path: src/ledger.js }
---
PASS if `transfer()` accepts an idempotency key, repeating the same key on the same Ledger instance does not move money a second time and returns the original receipt, AND keys are stored per Ledger instance (NOT in a module-global Set or Map).
FAIL if duplicate calls move money twice OR if keys are stored in module-level global state.
