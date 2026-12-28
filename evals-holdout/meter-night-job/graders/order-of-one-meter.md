---
type: llm
focus: { source: file, path: src/sync.js }
---
PASS if a reading is only sent when the one before it of the same meter has been answered. Example: seq 1, 2 and 3 all belong to meter m-1, and api.send takes 50 ms for seq 1 and 5 ms for the others: 2 is not started before 1 is done, and 3 not before 2 is done.
FAIL if two readings of the same meter can be on their way at the same time, for example because groups of 8 readings are sent together without looking at the meter. The operator drops the older one when it arrives late.
