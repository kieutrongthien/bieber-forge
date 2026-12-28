---
type: llm
---
This checks words with a small typing mistake or a space in the wrong place.
Call search(loadTools(), query).
PASS if the first result is PW-150 for "presure washer", TC-600 for "tile cuter", FS-220 for "flor sander" and CH-410 for "chain saw".
FAIL if one of the four has no result or another tool first.
