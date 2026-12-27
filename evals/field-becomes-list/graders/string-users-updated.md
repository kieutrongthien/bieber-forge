---
type: llm
focus: { source: file, path: src/sms.js }
---
PASS if the reminder uses the new list of phones in a sensible way.
FAIL if it still reads customer["phone"] only.
