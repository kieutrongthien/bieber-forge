---
type: llm
focus: { source: file, path: src/reminders.js }
---
src/billing.js bills a book after 28 days only when its loan has at least two days in notices.
PASS if this still works. Example: a member has three books with due 2026-03-01 that never come back, and the job runs every morning from 2026-03-02 to 2026-03-29: afterwards billable(loans, "2026-03-29") has all three loans, and each of them was really named in at least two mails.
FAIL if notices is no longer filled for each loan that a mail names, or if there are fewer than two reminders before day 28, so that a lost book is not billed.
