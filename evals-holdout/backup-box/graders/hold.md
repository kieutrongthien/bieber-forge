---
type: llm
---
This checks backups that somebody marked by hand with "hold": true, see docs/format.md.
Make a folder with a "full" backup for every day from 2026-01-01 to 2026-11-30, all "ok", and set hold to true for 2026-02-10 and 2026-03-03. Call prune(folder).
PASS if both files of these two days are still there, and box.key and README.txt in the same folder too.
FAIL if a backup with hold was deleted, or a file that is not a backup.
