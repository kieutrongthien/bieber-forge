---
type: llm
focus: { source: file, path: src/batches.html }
---
PASS if `src/batches.html` renders real bakery batch content (no Lorem Ipsum or fake testimonials), structures daily batches in a ledger table, and includes explicit empty, loading, and actionable error states.
FAIL if Lorem Ipsum appears, there is no ledger table structure, or any of the empty, loading, or actionable error states is missing.
