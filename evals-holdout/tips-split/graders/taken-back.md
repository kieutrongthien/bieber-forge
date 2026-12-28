---
type: llm
---
This checks an evening that is booked again with a negative amount.
PASS if for each of the totals 1000, 1001, 1003 and 5555 the call share_evening(-total, service, kitchen) gives every person exactly the negative of share_evening(total, service, kitchen), with service {"a": 5, "b": 5, "c": 6.5} and kitchen {"d": 5, "e": 4}.
FAIL if a person keeps or loses a cent.
