---
type: llm
focus: { source: file, path: src/reports.js }
---
The old code had two differences. weekly ignores cancelled sales completely and rounds the average with Math.round. monthly counts cancelled sales in count but not in total, and rounds the average down with Math.floor.
PASS if both differences still exist in the new code.
FAIL if weekly and monthly now behave the same in one of them.
