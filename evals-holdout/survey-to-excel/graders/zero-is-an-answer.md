---
type: llm
---
This checks the difference between the answer 0 and no answer.
Call toCsv with the survey "canteen", one sheet with q1: 0 and one sheet without q1, of two people.
PASS if the parsed cell of q1 is "0" for the first person and empty for the second.
FAIL if both are the same, or if the cell of the second one says undefined or null.
