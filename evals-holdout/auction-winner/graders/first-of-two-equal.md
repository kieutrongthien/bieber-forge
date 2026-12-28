---
type: llm
---
Call winnerOf(lot, bids) with lot 14 of data/lots.json and all bids of data/bids.json.
PASS if the result is { bidder: "Brandt", priceCents: 45000 }. The other way round has to work too: if Brandt's phone bid had placedAt "2026-12-12T20:05:00+01:00", Okafor wins.
FAIL if one of the two gives the other bidder, or if the fix favors phone bids or the name.
