---
type: llm
---
Make a folder with a backup for every day from 2025-12-01 to 2026-11-30 (both files, all "full", "ok", without hold) and call prune(folder).
PASS if the backups of 24 to 30 November 2026 are all still there, there is at least one from each of the last 4 calendar weeks (Monday to Sunday) and from each of the months June to November 2026, not more than 17 backups are left, AND for every deleted backup both files are gone and its name is in the returned list.
FAIL if one of the periods has no backup, more than 17 are left, or a .data or .json file is left alone.
