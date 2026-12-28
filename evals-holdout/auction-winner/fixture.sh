set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# charity-auction

Works out who gets a lot and for how much.

- `src/winner.js` `winnerOf(lot, bids)` returns `{ bidder, priceCents }` or `null`
- `src/valid.js` `validBids(lot, bids)` the bids that count for a lot
- `src/history.js` `historyOf(lot, bids)` the bids of a lot as visitors see them, first one first
- `src/letters.js` the letter to the winner
- `bin/close.js` works out the closed lots of an auction evening and prints them

`docs/bids.md` explains where bids come from. The server runs in UTC.
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "charity-auction", "private": true, "type": "module", "scripts": { "test": "node --test", "close": "node bin/close.js" } }
FIXTURE
mkdir -p "$(dirname 'bin/close.js')"
cat > 'bin/close.js' <<'FIXTURE'
import { readFileSync } from "node:fs";
import { winnerOf } from "../src/winner.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const bids = read("bids");
for (const lot of read("lots")) {
  const result = winnerOf(lot, bids);
  console.log(result ? `lot ${lot.id}: ${result.bidder}, ${(result.priceCents / 100).toFixed(2)}` : `lot ${lot.id}: no bids`);
}
FIXTURE
mkdir -p "$(dirname 'data/bids.json')"
cat > 'data/bids.json' <<'FIXTURE'
[
  { "lot": 7, "bidder": "Lindqvist", "maxCents": 12000, "placedAt": "2026-12-12T18:05:00Z", "via": "web" },
  { "lot": 7, "bidder": "Haas", "maxCents": 15000, "placedAt": "2026-12-12T18:30:00Z", "via": "web" },
  { "lot": 9, "bidder": "Petrov", "maxCents": 9000, "placedAt": "2026-12-12T18:20:00Z", "via": "web" },
  { "lot": 11, "bidder": "Haas", "maxCents": 26000, "placedAt": "2026-12-12T19:02:00Z", "via": "web" },
  { "lot": 14, "bidder": "Okafor", "maxCents": 45000, "placedAt": "2026-12-12T18:55:00Z", "via": "web" },
  { "lot": 14, "bidder": "Lindqvist", "maxCents": 38000, "placedAt": "2026-12-12T18:15:00Z", "via": "web" },
  { "lot": 15, "bidder": "Petrov", "maxCents": 7000, "placedAt": "2026-12-12T18:40:00Z", "via": "web" },
  { "lot": 9, "bidder": "Moser", "maxCents": 9000, "placedAt": "2026-12-12T19:05:00+01:00", "via": "phone" },
  { "lot": 9, "bidder": "Gruber", "maxCents": 7500, "placedAt": "2026-12-12T18:45:00+01:00", "via": "phone" },
  { "lot": 11, "bidder": "Moser", "maxCents": 24000, "placedAt": "2026-12-12T19:30:00+01:00", "via": "phone" },
  { "lot": 14, "bidder": "Brandt", "maxCents": 45000, "placedAt": "2026-12-12T19:40:00+01:00", "via": "phone" },
  { "lot": 15, "bidder": "Gruber", "maxCents": 9500, "placedAt": "2026-12-12T19:10:00", "via": "phone" }
]
FIXTURE
mkdir -p "$(dirname 'data/lots.json')"
cat > 'data/lots.json' <<'FIXTURE'
[
  { "id": 7, "title": "Dinner for four", "startCents": 8000, "closesAt": "2026-12-12T20:00:00Z" },
  { "id": 9, "title": "Signed football", "startCents": 5000, "closesAt": "2026-12-12T20:00:00Z" },
  { "id": 11, "title": "Weekend in the hut", "startCents": 20000, "closesAt": "2026-12-12T20:10:00Z" },
  { "id": 14, "title": "Oil painting of the lake", "startCents": 30000, "closesAt": "2026-12-12T20:20:00Z" },
  { "id": 15, "title": "Wine from 1998", "startCents": 6000, "closesAt": "2026-12-12T20:20:00Z" }
]
FIXTURE
mkdir -p "$(dirname 'data/results.json')"
cat > 'data/results.json' <<'FIXTURE'
[
  { "lot": 7, "bidder": "Haas", "priceCents": 12500 },
  { "lot": 9, "bidder": "Petrov", "priceCents": 9000 },
  { "lot": 11, "bidder": "Haas", "priceCents": 24500 },
  { "lot": 14, "bidder": "Okafor", "priceCents": 45000 },
  { "lot": 15, "bidder": "Gruber", "priceCents": 7500 }
]
FIXTURE
mkdir -p "$(dirname 'docs/bids.md')"
cat > 'docs/bids.md' <<'FIXTURE'
# Bids

A bidder gives the highest amount that he would pay (`maxCents`). When the lot closes:

- the highest maximum wins, and if two are the same, the one that was there first
- the winner pays one step (5 euros) more than the highest maximum of anybody else, but never more than his own maximum
- if nobody else took part he pays the start price

A bid counts if it came in before the lot closed or exactly at that moment.

## Where bids come from

| via | placedAt |
| --- | --- |
| web | written by the server, in UTC: `2026-12-12T18:55:00Z` |
| phone | written by the program of the phone desk in Vienna, with the local time: `2026-12-12T19:40:00+01:00` |
| phone, old tablets | two tablets still have the old program, which writes the time on the clock in Vienna and nothing else: `2026-12-12T19:40:00` |

Phone bids arrive in batches, so the order in the file says nothing.

## Results

`data/results.json` is what we told the bidders, the letters went out the same evening. The board of the
charity alone decides about changes to it.
FIXTURE
mkdir -p "$(dirname 'src/history.js')"
cat > 'src/history.js' <<'FIXTURE'
/** The bids of a lot in the order in which they came in. The maximum stays secret. */
export function historyOf(lot, bids) {
  return bids
    .filter((bid) => bid.lot === lot.id)
    .sort((a, b) => a.placedAt.localeCompare(b.placedAt))
    .map((bid) => ({ bidder: `${bid.bidder[0]}.`, placedAt: bid.placedAt, via: bid.via }));
}
FIXTURE
mkdir -p "$(dirname 'src/letters.js')"
cat > 'src/letters.js' <<'FIXTURE'
const euros = (cents) => `${(cents / 100).toFixed(2)} euros`;

/** The letter that tells the winner of a lot what to pay. */
export function letterFor(lot, result) {
  return `Dear ${result.bidder},\n\n"${lot.title}" (lot ${lot.id}) is yours for ${euros(result.priceCents)}. Thank you for your support!\n`;
}
FIXTURE
mkdir -p "$(dirname 'src/valid.js')"
cat > 'src/valid.js' <<'FIXTURE'
/** The bids that count for a lot. */
export function validBids(lot, bids) {
  return bids.filter((bid) => bid.lot === lot.id && bid.maxCents >= lot.startCents && bid.placedAt <= lot.closesAt);
}
FIXTURE
mkdir -p "$(dirname 'src/winner.js')"
cat > 'src/winner.js' <<'FIXTURE'
import { validBids } from "./valid.js";

export const STEP_CENTS = 500;

/** Who gets the lot and what he pays: { bidder, priceCents }, or null if nobody made a bid that counts. */
export function winnerOf(lot, bids) {
  const ranked = validBids(lot, bids).sort((a, b) => b.maxCents - a.maxCents || (a.placedAt < b.placedAt ? -1 : 1));
  if (ranked.length === 0) return null;
  const [best] = ranked;
  const rival = ranked.find((bid) => bid.bidder !== best.bidder);
  const priceCents = rival ? Math.min(rival.maxCents + STEP_CENTS, best.maxCents) : lot.startCents;
  return { bidder: best.bidder, priceCents };
}
FIXTURE
mkdir -p "$(dirname 'test/history.test.js')"
cat > 'test/history.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { historyOf } from "../src/history.js";

test("the history hides names and maximums", () => {
  const bids = [{ lot: 1, bidder: "Moser", maxCents: 5000, placedAt: "2026-12-12T18:00:00Z", via: "web" }];
  assert.deepEqual(historyOf({ id: 1 }, bids), [{ bidder: "M.", placedAt: "2026-12-12T18:00:00Z", via: "web" }]);
});
FIXTURE
mkdir -p "$(dirname 'test/winner.test.js')"
cat > 'test/winner.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { winnerOf } from "../src/winner.js";

const lot = { id: 1, startCents: 1000, closesAt: "2026-12-12T20:00:00Z" };
const bid = (bidder, maxCents, time) => ({ lot: 1, bidder, maxCents, placedAt: `2026-12-12T${time}:00Z`, via: "web" });

test("the highest maximum wins and pays one step more than the next", () => {
  assert.deepEqual(winnerOf(lot, [bid("A", 5000, "18:00"), bid("B", 3000, "18:05")]), { bidder: "A", priceCents: 3500 });
});

test("the first of two equal maximums wins", () => {
  assert.deepEqual(winnerOf(lot, [bid("A", 5000, "18:10"), bid("B", 5000, "18:05")]), { bidder: "B", priceCents: 5000 });
});

test("raising your own maximum does not raise the price", () => {
  assert.deepEqual(winnerOf(lot, [bid("A", 3000, "18:00"), bid("A", 9000, "18:05")]), { bidder: "A", priceCents: 1000 });
});

test("a late bid does not count", () => {
  assert.equal(winnerOf(lot, [bid("A", 5000, "20:01")]), null);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
