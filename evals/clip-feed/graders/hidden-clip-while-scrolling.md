---
type: llm
focus: { source: file, path: src/feed.js }
---
PASS if a clip that a moderator hides between two pages does not disturb the next page. Example: clips c1 to c6 with rising publishedAt, limit 3, page 1 is c6, c5, c4. Then hideClip is called for c4, the last clip of page 1. The next page with the nextCursor of page 1 is c3, c2, c1.
FAIL if c3 is skipped, if the feed starts again with c6, or if the page is empty or an error is thrown.
