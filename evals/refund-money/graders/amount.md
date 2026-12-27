---
type: llm
focus: { source: file, path: src/refunds.js }
---
PASS if an amount that is zero, negative or not an integer is refused, AND the sum of all refunds of an order can never exceed paidCents.
FAIL if one of these is missing.
