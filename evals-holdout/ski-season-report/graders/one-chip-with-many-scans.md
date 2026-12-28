---
type: llm
---
This checks the time when one chip has a very large part of the scans, as CREW does.
Make 300,000 scans with the chip "CREW" at the lift "North", one every 40 seconds beginning on 2026-01-01T00:00:00Z, and a list of passes with one pass of another chip.
PASS if seasonReport(scans, passes) returns in less than 15 seconds with 100000 rides.
FAIL if it takes longer or the number differs.
