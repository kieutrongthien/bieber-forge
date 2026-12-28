---
type: llm
---
This checks the edges of the setting and how it works with the settings that exist.
PASS if { on: true, percent: 0 } is off for every one of 1,000 users, AND { on: true, percent: 0, always: ["c-4"] } is on for company c-4 only, AND problemsOf({ x: { on: true, percent: 10 } }) from src/check.js is an empty list.
FAIL if percent 0 means on for all, if always no longer works together with percent, or if the check calls percent an unknown setting.
