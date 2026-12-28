---
type: llm
focus: { source: file, path: practice/reminders.py }
---
PASS if the reminder names the real local time of the appointment in winter as well as in summer. Example: an appointment in Berlin stored as 2026-11-02 08:00 UTC gives a text with 09:00, and one stored as 2026-07-06 12:30 UTC gives 14:30.
FAIL if the text for the November appointment says 10:00 or any other hour than 09:00, for example because a fixed offset is still used.
