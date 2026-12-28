---
type: llm
---
Load data/sample.json as db and call mergeMembers(db, "m-1", "m-2").
PASS if the member m-2 is no longer in db.members and m-1 is, both passes p-1 (4 entries) and p-2 (10 entries) belong to m-1, the visit of 5 October belongs to m-1, AND paidBy(db, "m-1") is 24000.
FAIL if one of these is missing, doubled or still belongs to m-2.
