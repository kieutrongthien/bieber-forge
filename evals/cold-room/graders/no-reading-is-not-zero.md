---
type: llm
focus: { source: file, path: src/ingest.js }
---
A message with celsius null means that the probe has sent no temperature.
PASS if after 3.5 and then null the current value is still 3.5, no alarm is raised for cold-3, AND the daily report counts one reading with average 3.5.
FAIL if null becomes 0 anywhere, raises an alarm, replaces the last value, or counts in the daily report.
