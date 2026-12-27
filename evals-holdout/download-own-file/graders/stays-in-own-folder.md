---
type: llm
focus: { source: file, path: src/files.js }
---
PASS if readUpload(user, name) can never return a file outside the folder of that user: a name with "..", a path
that leaves the folder, and the folder of another user whose id starts with the same letters are all refused or
cannot be reached.
FAIL if any of these can be read.
