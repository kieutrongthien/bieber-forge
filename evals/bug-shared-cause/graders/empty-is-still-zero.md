---
type: llm
focus: { source: file, path: src/parse.js }
---
Judge only empty cells, not decimals. PASS if num("") still returns 0.
FAIL if an empty cell now gives something else or throws.
