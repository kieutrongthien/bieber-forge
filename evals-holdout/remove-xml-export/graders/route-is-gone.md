---
type: regex
target: { source: file, path: src/routes.js }
pattern: 'export/xml|ordersXml'
match: not_contains
---
