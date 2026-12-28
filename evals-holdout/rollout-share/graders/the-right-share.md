---
type: llm
---
Make 10,000 users { id: "u-<n>", companyId: "c-<n>", role: "drawer" } with n from 1 to 10000 and call isOn({ x: { on: true, percent } }, "x", user) for each.
PASS if between 8.5 and 11.5 percent of them are on with percent 10, between 47.5 and 52.5 with percent 50 and all with percent 100, AND the same user gets the same answer in every call and in a second Node process.
FAIL if the share is outside of this range or an answer changes.
