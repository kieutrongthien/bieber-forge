---
type: llm
focus: { source: file, path: src/rooms.js }
---
config/rooms.json gives the room cold-4 (fresh meat) the highest temperature 0.
PASS if limitsFor("cold-4") gives { min: -2, max: 0 }, so that a reading of 3 in cold-4 raises a "too warm" alarm, AND a room without its own limits (cold-1) still gets 2 to 8.
FAIL if the 0 in the config is replaced by the default 8, so that fresh meat at 3 degrees raises no alarm.
