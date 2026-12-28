---
type: llm
---
This checks two different switches with the same percent.
Take 10,000 users { id: "u-<n>", companyId: "c-<n>" } and the switches "toolbar" and "export", both { on: true, percent: 10 }.
PASS if fewer than 300 users have both (about 100 are expected when the switches are independent).
FAIL if the same customers get every new feature first, which means that about 1,000 users have both.
