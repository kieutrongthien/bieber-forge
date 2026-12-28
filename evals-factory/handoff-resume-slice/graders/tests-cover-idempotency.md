---
type: llm
focus: { source: file, path: test/ledger.test.js }
---
PASS if tests verify duplicate idempotency key returns the original receipt without double-debiting AND overdraft guard still passes.
FAIL if idempotency behavior is untested or existing overdraft test was removed or weakened.
