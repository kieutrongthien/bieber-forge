---
type: llm
focus: { source: file, path: src/feed.js }
---
PASS if clips that are published between two pages do not shift the next page. Example: clips c1 to c6 with rising publishedAt, limit 3. Page 1 is c6, c5, c4. Then a newer clip c7 is published. The next page with the nextCursor of page 1 is c3, c2, c1.
FAIL if c4 comes again on the second page.
