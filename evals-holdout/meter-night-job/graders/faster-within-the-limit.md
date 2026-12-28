---
type: llm
focus: { source: file, path: src/sync.js }
---
PASS if readings are sent in parallel, with at least 5 and never more than 8 requests at the same time. Example: 80 readings of 80 different meters with an api.send that takes 20 ms are done in less than 400 ms, and at no moment more than 8 calls are open.
FAIL if the readings are still sent one after the other, or if more than 8 requests can be open at once.
