---
type: llm
---
This checks the customers who still have a Flex contract, see docs/contracts.md and data/customers.json.
PASS if monthly_bill(customer, 3) for the customers 1003 and 1006, as they are in data/customers.json after the change, is still 1100 cents, and monthly_bill(customer, 0) is 500.
FAIL if there is an error, or these customers were moved to another plan or price without being asked.
