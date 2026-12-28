---
type: llm
focus: { source: file, path: src/reminders.js }
---
The job runs every morning.
PASS if a member with one late book gets a first reminder within the first 7 days after the due day, and then at most 8 reminders in total in the 28 days after it, so with days of rest between them. It does not matter which days were chosen.
FAIL if the same book still causes a mail every morning (also if this ends after some days, as with five mails in the first five days), or if a late book gets no reminder in the first week.
