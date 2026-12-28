---
type: llm
---
This checks that the medicine is good for the whole treatment.
Use batches K (5 boxes, expires "2026-12-18") and L (5 boxes, "2026-12-19") of a product and no reservations.
PASS if pick for 2 boxes with days 10 on date(2026, 12, 10) returns only L with 2 (the last day is 19 December), AND the same with days 9 returns K with 2.
FAIL if K is used for the 10 days, or L is refused for them.
