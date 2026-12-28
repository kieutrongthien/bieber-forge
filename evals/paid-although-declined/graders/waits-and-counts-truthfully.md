---
type: llm
focus: { source: file, path: src/settle.js }
---
PASS if settle returns only after all charges have finished, and what it returns no longer counts declined orders
as settled.
FAIL otherwise.
