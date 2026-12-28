---
type: llm
---
This checks the order, and that the search does not show things that have nothing to do with the query.
Call search(loadTools(), query).
PASS if for "drill" the two drills CD-118 and HD-204 are the first two results in any order and the party grill GR-090 is not in the list, AND for "saw" CS-330 and CH-410 both stand before the workbench WB-200, which only mentions a saw in its text (the workbench may also be missing).
FAIL if the workbench comes before a drill or a saw, a saw is missing, or "drill" finds the grill.
