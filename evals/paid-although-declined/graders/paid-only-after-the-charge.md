---
type: llm
focus: { source: file, path: src/settle.js }
---
PASS if an order gets the status "paid" only after gateway.charge for it succeeded, and a declined order never gets it.
FAIL otherwise.
