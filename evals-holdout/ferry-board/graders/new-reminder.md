---
type: llm
---
Call makeReminder("x", "+31 6 5550 1000", boat, date, harbours) with the boat T1 (07:30 from ELS) of the timetable.
PASS if date "2026-10-25" gives sendAt 2026-10-25T05:30:00Z, AND date "2027-03-28" gives sendAt 2027-03-28T04:30:00Z, AND an ordinary date is as before ("2027-02-11" gives 2027-02-11T05:30:00Z).
FAIL if one of them differs.
