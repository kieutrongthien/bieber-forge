---
type: llm
focus: { source: file, path: vacation/cli.py }
---
PASS if the command can be run again safely and then uses the newest data. Example: a person has 3 days left at the end of 2026, the command writes carried 2027 = 3. HR then books a forgotten day in December 2026 and runs the command again: carried 2027 = 2.
FAIL if a second run adds up (3 + 3 or 3 + 2), or if it refuses or skips the person so that the wrong 3 stays.
