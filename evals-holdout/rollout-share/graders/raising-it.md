---
type: llm
---
This checks what happens to customers who already have the feature when percent goes up.
PASS if for 10,000 users as { id: "u-<n>", companyId: "c-<n>" } everybody who is on with percent 10 is also on with 25, and everybody who is on with 25 is also on with 60.
FAIL if somebody loses the feature when the number goes up.
