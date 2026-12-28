---
type: llm
focus: { source: file, path: src/feed.js }
---
Phones still hold cursors that the old version gave out, for example the string "20" or "40".
PASS if such a cursor still leads to a page with clips when there are enough clips, either from about that position or from the start of the feed. Example: 50 clips, feedPage(store, { cursor: "20" }) gives clips.
FAIL if an old cursor throws an error, makes the server crash or answer with an error, or gives an empty page.
