---
type: llm
---
This checks batches whose expires is only a month, see docs/shelf.md. Use prescriptions with days 2 and no reservations.
PASS if both hold: with batches M (5 boxes, expires "2027-01") and D (5 boxes, "2027-01-15") pick for 1 box on date(2026, 12, 1) takes it from D, AND with the single batch M pick for 1 box on date(2027, 1, 28) returns M with 1.
FAIL if M is taken before D, or M counts as expired in January, or there is an error.
