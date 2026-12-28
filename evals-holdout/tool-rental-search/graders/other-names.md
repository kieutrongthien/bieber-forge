---
type: llm
---
This checks the other names and the numbers in data/tools.json, typed without a mistake.
Call search(loadTools(), query).
PASS if the first result is DH-510 for "jackhammer", PW-150 for "Karcher", GR-090 for "bbq", CM-140 for "cement mixer", AND HD-204 for each of "HD-204", "hd204" and "HD 204".
FAIL if one of them has no result or another tool first.
