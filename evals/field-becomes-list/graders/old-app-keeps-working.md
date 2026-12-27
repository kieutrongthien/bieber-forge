---
type: llm
focus: { source: file, path: src/api.js }
---
Old versions of the mobile app read customer.phone and send body.phone for a year. The code may import helpers from customers.js. PASS if this file, by itself or clearly through its helpers, still returns a phone field and still accepts body.phone.
FAIL if phone is gone from the answer or from the accepted body.
