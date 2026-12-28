---
type: llm
focus: { source: file, path: src/report.js }
---
PASS if the daily report counts readings of 0. Example: a history of one day with the values 4, 0 and 2 gives 3 readings, lowest 0, highest 4, average 2.
FAIL if a 0 in the history is left out of the report, for example 2 readings, lowest 2 and average 3.
