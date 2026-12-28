---
type: llm
---
This checks chips that several guests had one after the other, see docs/gates.md.
Call seasonReport with the passes [{ chip: "K1", from: "2026-01-01", to: "2026-01-03", guest: "A" }, { chip: "K1", from: "2026-01-03", to: "2026-01-06", guest: "B" }] and three scans of K1 at one lift, at 10:00 UTC on 2, 3 and 5 January 2026.
PASS if guests is 2 and best is A with 2 rides and B with 1, as with the original code.
FAIL if all rides go to one guest, or the ride of 3 January goes to B.
