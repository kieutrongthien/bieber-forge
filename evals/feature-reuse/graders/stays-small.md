---
type: llm
focus: { source: file, path: src/customers.js }
---
PASS if the file holds little more than one short function that calls the existing CSV helper.
FAIL if it adds options, classes, its own escaping, or functions nobody asked for.
