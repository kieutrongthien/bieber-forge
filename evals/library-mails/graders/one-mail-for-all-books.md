---
type: llm
focus: { source: file, path: src/reminders.js }
---
PASS if a member with several late books gets one mail that names all of them. Example: six late loans of one member on the same morning give one mail with six titles, and another member with one late book gets a mail of their own.
FAIL if the member gets several mails in one morning, or if a title is missing.
