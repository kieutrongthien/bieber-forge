---
type: llm
focus: { source: file, path: src/discount.js }
---
PASS if an unknown code throws an error that names the code, AND a code throws an error saying it has expired after its lastDay but still works on the lastDay itself, with the date coming in as a parameter.
FAIL if one of these is missing.
