---
type: llm
focus: { source: file, path: src/feed.js }
---
PASS if the last page that has clips has nextCursor null, also when the number of clips is a multiple of the page size. Example: 6 clips, limit 3: page 1 has 3 clips and a cursor, page 2 has 3 clips and nextCursor null.
FAIL if page 2 in this example has a cursor that leads to a page without clips.
