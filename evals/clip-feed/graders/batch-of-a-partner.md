---
type: llm
focus: { source: file, path: src/feed.js }
---
All clips of a partner batch have the same publishedAt.
PASS if every clip of a batch is shown exactly once, also when a page ends in the middle of the batch. Example: importBatch with 5 titles at one moment, limit 2: the walk through all pages gives 5 different clips.
FAIL if clips with the same publishedAt as the last clip of a page are skipped or come twice.
