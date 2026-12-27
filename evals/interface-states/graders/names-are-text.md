---
type: llm
focus: { source: file, path: public/invoices.html }
---
PASS if data from the server cannot become HTML, for example because it is written with textContent or escaped.
FAIL if customer or number goes into innerHTML or a similar call without escaping.
