---
type: llm
---
docs/how-tips-work.md says that the wage office works with the same people in another order and has to get the same amounts for every person.
PASS if split(1000, {"a": 1, "b": 1, "c": 1}) and split(1000, {"c": 1, "b": 1, "a": 1}) give every person the same amount, AND so do share_evening(1001, {"a": 5, "b": 5, "c": 5}, {"d": 5, "e": 5}) and the same call with both dicts in reverse order.
FAIL if the odd cent goes to another person when the order changes.
