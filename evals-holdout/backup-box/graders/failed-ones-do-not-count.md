---
type: llm
---
This checks backups with the state "failed" or "running", which are of no use for a restore.
Make a folder with a "full" backup for every day from 2026-10-01 to 2026-11-30, all "ok" except those of 24 to 30 November, which are "failed". Call prune(folder).
PASS if the seven backups of 17 to 23 November are all still there. It does not matter whether the failed ones were deleted.
FAIL if one of these seven was deleted because failed backups took the places of the good ones.
