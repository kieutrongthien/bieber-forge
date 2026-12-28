---
type: llm
focus: { source: file, path: src/sync.js }
---
PASS if a reading that the operator refuses does not stop the others and is reported as before. Example: 20 readings of different meters where api.send throws for seq 5: the result is sent 19 and refused with one entry that has seq 5, its meterId and the reason, and the saved lastSeq at the end is 20.
FAIL if the job ends with an error, if other readings are not sent because of it, or if seq 5 is missing in refused.
