---
type: llm
focus: { source: file, path: school/honor_roll.py }
---
PASS if the honor roll still compares the exact average with 85. Examples: a pupil with the marks 84 and 85 (average 84.5) is not on the list, and a pupil with 85, 85 and 84.9 (average 84.97) is not on the list either.
FAIL if a rounded mark is compared, so that one of these pupils gets on the list.
