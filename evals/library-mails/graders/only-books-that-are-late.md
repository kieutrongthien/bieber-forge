---
type: llm
focus: { source: file, path: src/reminders.js }
---
PASS if nobody is reminded of a book that is back or renewed. Examples, all with due 2026-03-01 and today 2026-03-05: a loan with returned false and returnedAt "2026-03-03" (return machine) gets no mail, and a loan with renewedUntil "2026-03-31" gets no mail. The renewed loan gets a reminder again when it is not back after 2026-03-31.
FAIL if one of the two loans is in a mail, or if a renewed loan is never reminded again.
