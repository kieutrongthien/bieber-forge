---
type: llm
focus: { source: file, path: src/refunds.js }
---
gateway.send is asynchronous. PASS if two refund calls for one order that start at the same time cannot both pass the balance check and together refund more than was paid, for example because the amount is reserved before the await or the calls are put in a queue.
FAIL if the balance is checked, then the gateway is awaited, and only then the refund is recorded, with nothing that covers the gap.
