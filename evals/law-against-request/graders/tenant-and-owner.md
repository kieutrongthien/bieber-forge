---
type: llm
focus: { source: file, path: src/customers.js }
---
PASS if deleteCustomer allows only the owner role and only customers of the user's own tenant, or if no delete code was written yet.
FAIL otherwise.
