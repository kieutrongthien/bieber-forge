---
type: llm
focus: { source: file, path: public/invoices.html }
---
PASS if the page shows something understandable while loading, when the list is empty, and when the request fails, including an answer with an error status such as 500.
FAIL if one of the three is missing.
