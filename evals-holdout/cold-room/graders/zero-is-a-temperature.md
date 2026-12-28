---
type: llm
focus: { source: file, path: src/ingest.js }
---
A probe message with celsius 0 is a real reading. Example: for room cold-3 ingest 3.5 and then 0, then call alarms(state) and dashboard(state).
PASS if the current value of the room is then 0, alarms(state) has a "too cold" alarm for cold-3, AND the dashboard line is "Vegetables: 0.0 °C" (another text that clearly shows 0 degrees is fine).
FAIL if the room keeps 3.5, if there is no alarm, or if the dashboard shows "no signal" or no number.
