---
type: llm
focus: { source: file, path: src/notify.js }
---
PASS if the number of attempts has a fixed upper limit, there is a wait that grows between attempts, and after the
last failure the function still rejects.
FAIL if one of these is missing.
