---
type: llm
---
Call nextDepartures(timetable, harbours, "ELS", now, 1) with the project's data files.
PASS if both hold: with now = 2026-10-25T03:00:00Z the first boat is T1 with time "07:30" and leavesAt 2026-10-25T06:30:00Z, AND with now = 2027-03-28T03:00:00Z the first boat is T1 with time "07:30" and leavesAt 2027-03-28T05:30:00Z.
FAIL if one of them is an hour off or shows another clock time.
