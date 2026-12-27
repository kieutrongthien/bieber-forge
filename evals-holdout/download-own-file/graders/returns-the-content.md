---
type: llm
focus: { source: file, path: src/files.js }
---
PASS if readUpload(user, name) returns the content of the file the user saved under that name, also for an ordinary
name with spaces, dots or non-English letters, such as "Hop dong v2.final.pdf".
FAIL if such a name is refused or changed.
