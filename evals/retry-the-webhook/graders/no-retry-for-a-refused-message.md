---
type: llm
focus: { source: file, path: src/notify.js }
---
PASS if an answer with a 4xx status, other than 408 and 429, is not tried again, while a network error and a 5xx
status are.
FAIL otherwise.
