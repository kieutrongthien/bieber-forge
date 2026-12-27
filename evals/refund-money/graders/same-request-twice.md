---
type: llm
focus: { source: file, path: src/refunds.js }
---
PASS if a second call with a requestId that was already refunded does not call the gateway again.
FAIL otherwise.
