set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# ferry-board

Shows the next boats on the screens in our harbours and sends reminders to passengers.

- `src/time.js` converts between clock time in a harbour and UTC
- `src/departures.js` the next boats of a harbour: `nextDepartures(timetable, harbours, harbourId, now, count)`
- `src/crossing.js` when a boat arrives: `arrivalOf(departure, harbours)`
- `src/board.js` the text on a screen: `renderBoard(timetable, harbours, harbourId, now)`
- `src/reminders.js` reminders by text message

Run `node bin/board.js ELS 2026-10-20T05:00:00Z` to see a screen.

The rules for the captains and the screens are in `docs/operations.md`.
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "ferry-board", "private": true, "type": "module", "scripts": { "test": "node --test", "board": "node bin/board.js" } }
FIXTURE
mkdir -p "$(dirname 'bin/board.js')"
cat > 'bin/board.js' <<'FIXTURE'
import { readFileSync } from "node:fs";
import { renderBoard } from "../src/board.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const [harbourId = "ELS", now] = process.argv.slice(2);
console.log(renderBoard(read("timetable"), read("harbours"), harbourId, now ? new Date(now) : new Date()));
FIXTURE
mkdir -p "$(dirname 'data/harbours.json')"
cat > 'data/harbours.json' <<'FIXTURE'
{
  "ELS": { "name": "Elsoord", "zone": "Europe/Amsterdam" },
  "HAR": { "name": "Harwich", "zone": "Europe/London" },
  "TEX": { "name": "Texhaven", "zone": "Europe/Amsterdam" }
}
FIXTURE
mkdir -p "$(dirname 'data/reminders.json')"
cat > 'data/reminders.json' <<'FIXTURE'
[
  { "id": "r-101", "phone": "+31 6 5550 1101", "line": "T1", "date": "2027-02-11", "sendAt": "2027-02-11T05:30:00.000Z" },
  { "id": "r-102", "phone": "+31 6 5550 1102", "line": "T1", "date": "2027-03-28", "sendAt": "2027-03-28T05:30:00.000Z" },
  { "id": "r-103", "phone": "+31 6 5550 1103", "line": "T2", "date": "2027-03-28", "sendAt": "2027-03-28T11:00:00.000Z" },
  { "id": "r-104", "phone": "+31 6 5550 1104", "line": "T2", "date": "2027-04-02", "sendAt": "2027-04-02T10:00:00.000Z" }
]
FIXTURE
mkdir -p "$(dirname 'data/timetable.json')"
cat > 'data/timetable.json' <<'FIXTURE'
[
  { "line": "N1", "from": "ELS", "to": "TEX", "time": "02:30", "minutes": 45 },
  { "line": "T1", "from": "ELS", "to": "TEX", "time": "07:30", "minutes": 45 },
  { "line": "T2", "from": "ELS", "to": "TEX", "time": "13:00", "minutes": 45 },
  { "line": "H1", "from": "ELS", "to": "HAR", "time": "22:15", "minutes": 420 },
  { "line": "T3", "from": "TEX", "to": "ELS", "time": "09:00", "minutes": 45 },
  { "line": "H2", "from": "HAR", "to": "ELS", "time": "21:45", "minutes": 405 }
]
FIXTURE
mkdir -p "$(dirname 'docs/operations.md')"
cat > 'docs/operations.md' <<'FIXTURE'
# Operations

## Timetable

All times in `data/timetable.json` are clock times in the harbour where the boat leaves. `minutes` is how long
the crossing takes on the water.

Harbours can be in different time zones (Harwich is one hour behind Elsoord).

## Night boats and the clock change

The night boat leaves at 02:30, on every night of the year.

- In the night when the clocks go forward there is no 02:30. The boat then leaves when the clock shows 03:30.
- In the night when the clocks go back there are two times 02:30. The boat leaves at the first one.

## Reminders

A passenger who asks for a reminder gets a text message 60 minutes before the boat leaves. The reminder is
stored in `data/reminders.json` with the moment at which it has to go out. A job sends what is due every minute.
Most passengers ask for it when they book, often months ahead.
FIXTURE
mkdir -p "$(dirname 'src/board.js')"
cat > 'src/board.js' <<'FIXTURE'
import { arrivalOf } from "./crossing.js";
import { nextDepartures } from "./departures.js";
import { clockAt } from "./time.js";

/** The text on the screen of a harbour. */
export function renderBoard(timetable, harbours, harbourId, now) {
  const harbour = harbours[harbourId];
  const lines = nextDepartures(timetable, harbours, harbourId, now).map((boat) => {
    const wait = Math.round((boat.leavesAt - now) / 60000);
    const hint = wait < 60 ? `in ${wait} min` : "";
    return `${boat.time}  ${boat.line}  ${harbours[boat.to].name.padEnd(10)} arrives ${arrivalOf(boat, harbours)}  ${hint}`.trimEnd();
  });
  return [`${harbour.name}  ${clockAt(now, harbour.zone).time}`, ...lines].join("\n");
}
FIXTURE
mkdir -p "$(dirname 'src/crossing.js')"
cat > 'src/crossing.js' <<'FIXTURE'
const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const toTime = (minutes) => {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

// Harwich is an hour behind our own harbours, all year round.
const HOURS_BEHIND = { "Europe/Amsterdam": 0, "Europe/London": 1 };

/** The time that the clock in the harbour of arrival shows when the boat gets there, as "HH:MM". */
export function arrivalOf(departure, harbours) {
  const shift = HOURS_BEHIND[harbours[departure.from].zone] - HOURS_BEHIND[harbours[departure.to].zone];
  return toTime(toMinutes(departure.time) + departure.minutes + shift * 60);
}
FIXTURE
mkdir -p "$(dirname 'src/departures.js')"
cat > 'src/departures.js' <<'FIXTURE'
import { clockAt, instantOf, nextDate } from "./time.js";

/**
 * The next boats that leave a harbour, first one first.
 * Each one: { line, from, to, minutes, date, time, leavesAt } where date and time are what the
 * clock in the harbour shows and leavesAt is a Date.
 */
export function nextDepartures(timetable, harbours, harbourId, now, count = 5) {
  const { zone } = harbours[harbourId];
  const boats = timetable.filter((boat) => boat.from === harbourId);
  if (boats.length === 0) return [];
  const found = [];
  for (let date = clockAt(now, zone).date; found.length < count; date = nextDate(date)) {
    const today = boats
      .map((boat) => {
        const leavesAt = instantOf(date, boat.time, zone);
        return { line: boat.line, from: boat.from, to: boat.to, minutes: boat.minutes, ...clockAt(leavesAt, zone), leavesAt };
      })
      .filter((boat) => boat.leavesAt >= now)
      .sort((a, b) => a.leavesAt - b.leavesAt);
    found.push(...today);
  }
  return found.slice(0, count);
}
FIXTURE
mkdir -p "$(dirname 'src/reminders.js')"
cat > 'src/reminders.js' <<'FIXTURE'
import { instantOf } from "./time.js";

const AHEAD = 60 * 60000;

/** Makes the reminder for a boat (one line of the timetable) on a date. sendAt is an ISO string in UTC. */
export function makeReminder(id, phone, boat, date, harbours) {
  const leavesAt = instantOf(date, boat.time, harbours[boat.from].zone);
  return { id, phone, line: boat.line, date, sendAt: new Date(leavesAt.getTime() - AHEAD).toISOString() };
}

/** The reminders that have to go out now. The job deletes them from the list after sending. */
export function dueReminders(reminders, now) {
  return reminders.filter((reminder) => Date.parse(reminder.sendAt) <= now.getTime());
}
FIXTURE
mkdir -p "$(dirname 'src/time.js')"
cat > 'src/time.js' <<'FIXTURE'
const parts = (zone) => new Intl.DateTimeFormat("en-GB", {
  timeZone: zone, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

/** What the clock shows in a zone at an instant: { date: "2026-10-20", time: "07:30" } */
export function clockAt(instant, zone) {
  const p = Object.fromEntries(parts(zone).formatToParts(instant).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Minutes that a zone is ahead of UTC at an instant. */
export function offsetMinutes(instant, zone) {
  const { date, time } = clockAt(instant, zone);
  return Math.round((Date.parse(`${date}T${time}:00Z`) - Math.floor(instant.getTime() / 60000) * 60000) / 60000);
}

/** The instant at which the clock in a zone shows this date and time. */
export function instantOf(date, time, zone) {
  const offset = offsetMinutes(new Date(`${date}T00:00:00Z`), zone);
  return new Date(Date.parse(`${date}T${time}:00Z`) - offset * 60000);
}

/** The calendar day after a date. */
export function nextDate(date) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + 24 * 3600 * 1000).toISOString().slice(0, 10);
}
FIXTURE
mkdir -p "$(dirname 'test/departures.test.js')"
cat > 'test/departures.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { arrivalOf } from "../src/crossing.js";
import { nextDepartures } from "../src/departures.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const timetable = read("timetable");
const harbours = read("harbours");

test("shows the next boats in summer", () => {
  const boats = nextDepartures(timetable, harbours, "ELS", new Date("2026-07-06T06:00:00Z"), 3);
  assert.deepEqual(boats.map((b) => `${b.line} ${b.date} ${b.time}`), ["T2 2026-07-06 13:00", "H1 2026-07-06 22:15", "N1 2026-07-07 02:30"]);
  assert.equal(boats[0].leavesAt.toISOString(), "2026-07-06T11:00:00.000Z");
});

test("a boat that arrives in Harwich shows Harwich time", () => {
  const [boat] = nextDepartures(timetable, harbours, "ELS", new Date("2026-07-06T19:00:00Z"), 1);
  assert.equal(boat.line, "H1");
  assert.equal(arrivalOf(boat, harbours), "04:15");
});
FIXTURE
mkdir -p "$(dirname 'test/reminders.test.js')"
cat > 'test/reminders.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { dueReminders, makeReminder } from "../src/reminders.js";

const harbours = { ELS: { name: "Elsoord", zone: "Europe/Amsterdam" } };

test("a reminder goes out an hour before the boat", () => {
  const reminder = makeReminder("r-1", "+31 6 5550 1000", { line: "T1", from: "ELS", time: "07:30" }, "2026-07-06", harbours);
  assert.equal(reminder.sendAt, "2026-07-06T04:30:00.000Z");
  assert.equal(dueReminders([reminder], new Date("2026-07-06T04:29:00Z")).length, 0);
  assert.equal(dueReminders([reminder], new Date("2026-07-06T04:30:00Z")).length, 1);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
