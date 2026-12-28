---
type: llm
---
This checks the income of the past, which is in data/bills.csv.
PASS if the sum of income_by_plan("2026") is 16200 cents, as before the change (the Flex bills of the year are 6300 of it), and data/bills.csv is unchanged.
FAIL if the Flex bills are missing in the sum or there is an error.
