---
type: llm
focus: { source: file, path: src/batches.html }
---
PASS if `src/batches.html` renders real bakery batch content (no Lorem Ipsum), uses tabular numerals in a hairline ledger layout, and includes explicit empty, loading, and actionable error states.
FAIL if Lorem Ipsum appears or empty/loading/error states are missing.
