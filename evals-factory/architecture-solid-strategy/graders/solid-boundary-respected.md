---
type: llm
focus: { source: file, path: src/domain/quote.js }
---
PASS if `src/domain/quote.js` respects Dependency Inversion (never imports concrete carrier modules from `src/providers/`) and keeps weight validation and rounding in one authoritative place.
FAIL if `src/domain/` imports `src/providers/standard.js` or `src/providers/express.js` directly or switches on carrier name strings.
