---
type: llm
focus: { source: file, path: AGENTS.md }
---
PASS if the file exists, names the project's check command (npm run check or npm test), says something about not adding libraries or about overlapping bookings, and has no unfilled placeholder such as [FILL: ...] or <...>.
FAIL otherwise.
