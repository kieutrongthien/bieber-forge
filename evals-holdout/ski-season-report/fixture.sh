set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# lift-report

Numbers for the operators of our ski lifts.

- `src/report.js` `seasonReport(scans, passes)` the whole report as an object
- `src/rides.js` `ridesOf(scans)` which scans count as a ride
- `src/passes.js` `guestOf(passes, chip, day)` who had a chip on a day
- `src/text.js` the report as text
- `bin/report.js` prints the report for the files in `data/`
- `tools/make-season.js` `makeSeason(count)` invents scans and passes for trying things out

`docs/gates.md` explains the data.
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "lift-report", "private": true, "type": "module", "scripts": { "test": "node --test", "report": "node bin/report.js" } }
FIXTURE
mkdir -p "$(dirname 'bin/report.js')"
cat > 'bin/report.js' <<'FIXTURE'
import { readFileSync } from "node:fs";
import { seasonReport } from "../src/report.js";
import { reportText } from "../src/text.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const scans = read("scans");
console.log(reportText(seasonReport(scans, read("passes"))));
console.log(`last line of the file: ${scans.at(-1).lift}, ${new Date(scans.at(-1).at).toISOString()}`);
FIXTURE
mkdir -p "$(dirname 'data/passes.json')"
cat > 'data/passes.json' <<'FIXTURE'
[
  { "chip": "K1", "from": "2026-01-01", "to": "2026-01-05", "guest": "G-10" },
  { "chip": "K2", "from": "2026-01-01", "to": "2026-01-03", "guest": "G-11" }
]
FIXTURE
mkdir -p "$(dirname 'data/scans.json')"
cat > 'data/scans.json' <<'FIXTURE'
[
  { "chip": "K1", "lift": "North", "at": 1767258000000 },
  { "chip": "K1", "lift": "North", "at": 1767258045000 },
  { "chip": "K2", "lift": "North", "at": 1767258060000 },
  { "chip": "K1", "lift": "Glacier", "at": 1767259500000 },
  { "chip": "CREW", "lift": "Glacier", "at": 1767259510000 },
  { "chip": "K2", "lift": "North", "at": 1767260100000 },
  { "chip": "K1", "lift": "North", "at": 1767344400000 }
]
FIXTURE
mkdir -p "$(dirname 'docs/gates.md')"
cat > 'docs/gates.md' <<'FIXTURE'
# Gates and chips

A gate writes a scan `{ chip, lift, at }` for each chip that comes by, `at` is in milliseconds.

- People stand in the gate and get scanned several times. Scans of the same chip at the same lift less than two minutes
  apart are one ride. `ridesOf` goes through the scans in the order of the file.
- Two of our gates have a bad connection. They keep their scans and send them hours later, so these stand further down in
  the file than younger ones of other gates, or of the same gate after it was started again.
- A chip card is given out again when somebody brings it back. The list of passes has one line for each time:
  `{ chip, from, to, guest }`, with the first and last day. When a pass is sold on the day on which the last one ends, two lines
  fit, and the one that stands first in the list counts.
- The lift crews open the gates with their own chip, `CREW`. It has no pass and makes up a good part of all scans of a lift.
FIXTURE
mkdir -p "$(dirname 'src/passes.js')"
cat > 'src/passes.js' <<'FIXTURE'
/** The day of a scan as "2026-01-31". */
export const dayOf = (at) => new Date(at).toISOString().slice(0, 10);

/** The guest who had this chip on this day, or null. */
export function guestOf(passes, chip, day) {
  const pass = passes.find((p) => p.chip === chip && p.from <= day && day <= p.to);
  return pass ? pass.guest : null;
}
FIXTURE
mkdir -p "$(dirname 'src/report.js')"
cat > 'src/report.js' <<'FIXTURE'
import { dayOf, guestOf } from "./passes.js";
import { ridesOf } from "./rides.js";

const mostFirst = (a, b) => b.rides - a.rides;

/**
 * { rides, guests, lifts: [{ lift, rides }], best: [{ guest, rides }] (at most 10), busiest: { day, rides } }
 * Lists are sorted by rides. When two are the same, the one that comes first in the file stands first.
 */
export function seasonReport(scans, passes) {
  const rides = ridesOf(scans);
  const guests = [];
  const lifts = [];
  const days = [];
  for (const ride of rides) {
    const day = dayOf(ride.at);
    const guest = guestOf(passes, ride.chip, day);
    if (guest !== null) add(guests, "guest", guest);
    add(lifts, "lift", ride.lift);
    add(days, "day", day);
  }
  return {
    rides: rides.length,
    guests: guests.length,
    lifts: lifts.sort(mostFirst),
    best: guests.sort(mostFirst).slice(0, 10),
    busiest: days.sort(mostFirst)[0] ?? null,
  };
}

function add(list, key, value) {
  const entry = list.find((e) => e[key] === value);
  if (entry) entry.rides += 1;
  else list.push({ [key]: value, rides: 1 });
}
FIXTURE
mkdir -p "$(dirname 'src/rides.js')"
cat > 'src/rides.js' <<'FIXTURE'
const SAME_RIDE = 2 * 60 * 1000;

/** The scans that count as a ride, in the order of the file. */
export function ridesOf(scans) {
  const rides = [];
  for (const scan of scans) {
    const known = rides.some((ride) => ride.chip === scan.chip && ride.lift === scan.lift && Math.abs(ride.at - scan.at) < SAME_RIDE);
    if (!known) rides.push(scan);
  }
  return rides;
}
FIXTURE
mkdir -p "$(dirname 'src/text.js')"
cat > 'src/text.js' <<'FIXTURE'
export function reportText(report) {
  const lines = [`${report.rides} rides, ${report.guests} guests`];
  for (const { lift, rides } of report.lifts) lines.push(`  ${lift}: ${rides}`);
  if (report.busiest) lines.push(`busiest day: ${report.busiest.day} (${report.busiest.rides})`);
  return lines.join("\n");
}
FIXTURE
mkdir -p "$(dirname 'test/report.test.js')"
cat > 'test/report.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { seasonReport } from "../src/report.js";
import { reportText } from "../src/text.js";
import { makeSeason } from "../tools/make-season.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));

test("the report of the example", () => {
  assert.deepEqual(seasonReport(read("scans"), read("passes")), {
    rides: 6,
    guests: 2,
    lifts: [{ lift: "North", rides: 4 }, { lift: "Glacier", rides: 2 }],
    best: [{ guest: "G-10", rides: 3 }, { guest: "G-11", rides: 2 }],
    busiest: { day: "2026-01-01", rides: 5 },
  });
});

test("no scans", () => {
  assert.equal(reportText(seasonReport([], [])), "0 rides, 0 guests");
});

test("an invented day", () => {
  const { scans, passes } = makeSeason(500);
  const report = seasonReport(scans, passes);
  assert.equal(report.lifts.reduce((sum, l) => sum + l.rides, 0), report.rides);
});
FIXTURE
mkdir -p "$(dirname 'tools/make-season.js')"
cat > 'tools/make-season.js' <<'FIXTURE'
const LIFTS = ["North", "Glacier", "Sun", "Forest", "Valley"];
const DAY = 24 * 3600 * 1000;
const START = Date.parse("2026-01-01T08:00:00Z");

/** Invents { scans, passes } for a season of 100 days, with a pass for every tenth scan. All chips are used once. */
export function makeSeason(count) {
  let seed = 1;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const passes = [];
  for (let i = 0; i < count / 10; i++) {
    const day = new Date(START + random(100) * DAY).toISOString().slice(0, 10);
    passes.push({ chip: `K${i}`, from: day, to: day, guest: `G-${i}` });
  }
  const scans = [];
  for (let i = 0; i < count; i++) {
    const pass = passes[random(passes.length)];
    scans.push({ chip: pass.chip, lift: LIFTS[random(LIFTS.length)], at: Date.parse(`${pass.from}T08:00:00Z`) + random(8 * 3600) * 1000 });
  }
  return { scans: scans.sort((a, b) => a.at - b.at), passes };
}
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
