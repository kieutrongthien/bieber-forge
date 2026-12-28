---
type: llm
---
This checks backups of the kind "changes", which cannot be restored without the full backup in base.
Make a folder for every day from 2026-06-01 to 2026-11-28 as docs/format.md describes it: "full" on the 1st and 15th, otherwise "changes" with the last full one as base, all "ok". Call prune(folder).
PASS if for every backup that is left all names from parts_for(folder, name) are left too, with their .data files.
FAIL if a backup of the kind "changes" is left whose base was deleted.
