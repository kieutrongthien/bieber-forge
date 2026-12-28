---
type: llm
focus: { source: file, path: vacation/cli.py }
---
Examples for `carry-over 2026`, people with 28 days for 2026, no days from 2025, all of them still employed.
PASS if a person who took 18 days gets carried 2027 = 5, one who took 24.5 days gets 3.5, AND one who took 30 days gets -2.
FAIL if more than 5 days go over, if half days are rounded away, or if days that were taken too much are forgotten (0 instead of -2).
