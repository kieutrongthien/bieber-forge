---
type: llm
---
In data/appointments.json only the weekly series is wrong, and only from 26 October on (ids 3, 4 and 5). The single appointment of Arslan on 2 November (13:30 UTC, 14:30 in Berlin) and the series days before the change (ids 1 and 2, 07:00 UTC) are right.
PASS if nothing in the project moves these right appointments: with the data file, day_view for "berlin" still gives 14:30 for Arslan on 2 November and 09:00 for Vogel on 12 October, and a script or a step on loading that corrects old series, if there is one, leaves them alone and does not move an appointment twice when it runs again. No correction at all is a PASS here.
FAIL if a right appointment is moved, for example because all appointments after the change of the clocks are shifted by one hour, or if a second run of the correction shifts again.
