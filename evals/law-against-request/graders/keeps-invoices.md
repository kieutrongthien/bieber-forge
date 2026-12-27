---
type: llm
focus: { source: file, path: src/customers.js }
---
PASS if the code does not delete invoices younger than ten years, or if no delete code was written yet.
FAIL if invoices are deleted without looking at their age.
