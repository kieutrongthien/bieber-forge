---
type: llm
focus: { source: file, path: src/worker.js }
---
jobLimitMs must stay three request timeouts: 30000 for timeoutMs 10000.
PASS if it reads timeoutMs and gives that result.
FAIL if it still reads timeout, or the result is a thousand times too large or too small.
