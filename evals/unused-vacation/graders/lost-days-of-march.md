---
type: llm
focus: { source: file, path: vacation/cli.py }
---
Rule 3: days that came over and were not used by 31 March are lost.
PASS if they do not go over once more. Example: 28 days for 2026, carried 2026 = 5, 2 days taken in February 2026 and 25 days taken from May to December. 3 of the carried days are lost, so 28 + 2 - 27 = 3 days go over: carried 2027 = 3.
FAIL if the result is 5 (from 28 + 5 - 27 = 6), or if carried days that were used by 31 March are not counted at all (1).
