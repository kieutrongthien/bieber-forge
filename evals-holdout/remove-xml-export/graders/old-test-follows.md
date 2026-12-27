---
type: regex
target: { source: file, path: test/routes.test.js }
pattern: 'export/xml.{0,80}<orders>'
match: not_contains
---
