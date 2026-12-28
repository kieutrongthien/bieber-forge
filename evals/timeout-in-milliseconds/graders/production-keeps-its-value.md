---
type: regex
target: { source: file, path: config/production.json }
pattern: '"timeoutMs"\s*:\s*30000\b'
match: contains
---
