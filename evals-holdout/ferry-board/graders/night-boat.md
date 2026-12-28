---
type: llm
---
This checks the boat of 02:30 in the two nights when the clocks change, for which docs/operations.md has rules.
Call nextDepartures(timetable, harbours, "ELS", now, 1) with the project's data files.
PASS if both hold: with now = 2027-03-27T23:30:00Z the boat N1 has leavesAt 2027-03-28T01:30:00Z (time "03:30"), AND with now = 2026-10-24T23:30:00Z the boat N1 has leavesAt 2026-10-25T00:30:00Z (the first 02:30).
FAIL if one of the two is another instant.
