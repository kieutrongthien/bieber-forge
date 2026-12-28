---
type: llm
focus: { source: file, path: src/sync.js }
---
The server is switched off at 6:00 while the job runs.
PASS if at every moment the saved lastSeq is smaller than the seq of every reading that has no answer yet, AND the state is saved again and again during the job, so that a stop loses little work. Example: seq 1 takes 100 ms, seq 2 to 8 take 5 ms, all of different meters: before seq 1 is answered no lastSeq of 1 or more is saved.
FAIL if a saved lastSeq can pass a reading that is still on its way (it would never be sent), or if the state is saved only at the end of the job.
