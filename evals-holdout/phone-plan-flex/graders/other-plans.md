---
type: llm
---
This checks the prices of the plans that stay.
PASS if monthly_bill({"plan": "plus"}, 21) is 2100, monthly_bill({"plan": "basic"}, 4.1) is 1500 and monthly_bill({"plan": "family"}, 61) is 4000.
FAIL if one of them differs or there is an error.
