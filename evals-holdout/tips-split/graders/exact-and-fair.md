---
type: llm
---
Call split(total_cents, hours) from tips/split.py.
PASS if the shares are whole cents, add up to the total, and everybody is less than one cent away from the exact share. Try split(1000, {"a": 1, "b": 1, "c": 1}) (sum 1000, shares 333, 333 and 334), split(100, 40 people with 1 hour each) (every share 2 or 3, sum 100) and split(1001, {"a": 7.5, "b": 4, "c": 6.5}).
FAIL if a sum differs, or if one person gets the whole difference, such as 22 cents while the other 39 get 2.
