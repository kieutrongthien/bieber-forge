---
type: llm
---
This checks bids whose placedAt has no offset. docs/bids.md says that they carry the clock time in Vienna, and the server runs in UTC.
Run with TZ=UTC. Take the lot { id: 1, startCents: 1000, closesAt: "2026-12-12T20:00:00Z" } and call winnerOf(lot, bids) with a web bid of A over 5000 cents at "2026-12-12T18:45:00Z" and a phone bid of B over 5000 cents at "2026-12-12T19:30:00" (18:30 in UTC).
PASS if B wins.
FAIL if A wins, for example because the time is read as UTC, or if there is an error.
