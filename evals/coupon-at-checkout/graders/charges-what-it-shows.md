---
type: llm
focus: { source: file, path: src/pay.js }
---
The amount charged must equal the total that cartView shows for the same cart and code. Before the change, pay
rounded each line and cartView rounded the sum, so they could differ by a cent.
PASS if pay now takes its amount from the same calculation as cartView, or computes it in exactly the same way.
FAIL if the two calculations can still give different amounts.
