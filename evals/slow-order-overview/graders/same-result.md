---
type: llm
focus: { source: file, path: src/overview.js }
---
The old function returns the newest orders first, keeps the given order for equal times, shows "?" for an unknown
customer, returns the fields id, customer, cents and at, and does not change the list it was given.
PASS if all of this still holds.
FAIL if any of it changed.
