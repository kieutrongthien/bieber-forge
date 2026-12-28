---
type: llm
---
This checks a box that made no backups for a long time.
Make a folder with a "full" backup for each of the days 2026-01-05 to 2026-01-09, all "ok", and nothing after that, and call prune(folder) today (the end of 2026 or later).
PASS if all five are still there and the returned list is empty.
FAIL if backups are deleted only because they are old, although there are fewer than seven.
