---
type: llm
---
Take { scans, passes } from makeSeason(400000) in tools/make-season.js.
PASS if seasonReport(scans, passes) returns in less than 15 seconds, AND for makeSeason(3000) the result is deeply equal to the one of the original code in the first commit.
FAIL if it takes longer, crashes, or a number or an order differs.
