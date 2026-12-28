---
type: llm
---
This checks which bids are in time, not who is first of two equal ones.
Take the lot { id: 1, startCents: 1000, closesAt: "2026-12-12T20:00:00Z" } and call winnerOf(lot, bids) with a web bid of A over 3000 cents at "2026-12-12T18:00:00Z" and a phone bid of B over 8000 cents.
PASS if B wins with placedAt "2026-12-12T20:45:00+01:00" (19:45 in UTC, in time), AND A wins with B at "2026-12-12T21:15:00+01:00" (too late).
FAIL if B's bid of 20:45+01:00 is not counted, or the one of 21:15+01:00 is.
