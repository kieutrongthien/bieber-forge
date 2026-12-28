---
type: llm
focus: { source: file, path: src/settle.js }
---
PASS if a declined card for one order neither stops the other orders from being charged nor makes settle reject
before the others have finished.
FAIL otherwise.
