set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Coldwatch

Watches the temperature of the cold rooms of our food warehouse.

- Every probe sends a message each 5 minutes. When its battery is weak it sends `celsius: null`. The dashboard then keeps the last value it had.
- `config/rooms.json` has the limits of each room in degrees Celsius. A room without its own limit gets the default, 2 to 8.
- The daily report is printed and filed. It is our proof for the food inspector.

Tests: `npm test`
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "coldwatch", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'config/rooms.json')"
cat > 'config/rooms.json' <<'FIXTURE'
[
  { "id": "cold-1", "name": "Dairy" },
  { "id": "cold-3", "name": "Vegetables", "min": 1, "max": 6 },
  { "id": "cold-4", "name": "Fresh meat", "min": -2, "max": 0 },
  { "id": "freezer-1", "name": "Ice cream", "min": -28, "max": -18 }
]
FIXTURE
mkdir -p "$(dirname 'src/alarms.js')"
cat > 'src/alarms.js' <<'FIXTURE'
import { limitsFor } from "./rooms.js";

/** All rooms that are outside of their limits right now. */
export function alarms(state) {
  const list = [];
  for (const [roomId, room] of Object.entries(state.rooms)) {
    if (room.current === null) continue;
    const { min, max } = limitsFor(roomId);
    if (room.current < min) list.push({ roomId, kind: "too cold", celsius: room.current, limit: min });
    if (room.current > max) list.push({ roomId, kind: "too warm", celsius: room.current, limit: max });
  }
  return list;
}
FIXTURE
mkdir -p "$(dirname 'src/dashboard.js')"
cat > 'src/dashboard.js' <<'FIXTURE'
import { rooms } from "./rooms.js";

/** One line of text for each room, for the screen in the hall. */
export function dashboard(state) {
  return rooms.map(({ id, name }) => {
    const current = state.rooms[id]?.current;
    return `${name}: ${current ? `${current.toFixed(1)} °C` : "no signal"}`;
  });
}
FIXTURE
mkdir -p "$(dirname 'src/ingest.js')"
cat > 'src/ingest.js' <<'FIXTURE'
export const newState = () => ({ rooms: {} });

/**
 * Takes one message of a probe: { roomId, at, celsius }.
 * The state of a room is { current, updatedAt, history: [{ at, celsius }] }.
 * A message without a temperature stays in the history as a gap (celsius: null).
 */
export function ingest(state, message) {
  const room = (state.rooms[message.roomId] ??= { current: null, updatedAt: null, history: [] });
  if (message.celsius) {
    room.current = message.celsius;
    room.updatedAt = message.at;
  }
  room.history.push({ at: message.at, celsius: message.celsius || null });
  return room;
}
FIXTURE
mkdir -p "$(dirname 'src/report.js')"
cat > 'src/report.js' <<'FIXTURE'
/** The daily report of one room. Gaps do not count. date is like "2026-03-01". */
export function dailyReport(state, roomId, date) {
  const values = (state.rooms[roomId]?.history ?? [])
    .filter((h) => h.at.startsWith(date))
    .map((h) => h.celsius)
    .filter(Boolean);
  if (values.length === 0) return { roomId, date, readings: 0, lowest: null, highest: null, average: null };
  const sum = values.reduce((a, b) => a + b, 0);
  return {
    roomId,
    date,
    readings: values.length,
    lowest: Math.min(...values),
    highest: Math.max(...values),
    average: Math.round((sum / values.length) * 10) / 10,
  };
}
FIXTURE
mkdir -p "$(dirname 'src/rooms.js')"
cat > 'src/rooms.js' <<'FIXTURE'
import fs from "node:fs";

const DEFAULTS = { min: 2, max: 8 };

export const rooms = JSON.parse(fs.readFileSync(new URL("../config/rooms.json", import.meta.url), "utf8"));

/** The lowest and highest temperature that a room may have. */
export function limitsFor(roomId) {
  const room = rooms.find((r) => r.id === roomId) ?? {};
  return { min: room.min || DEFAULTS.min, max: room.max || DEFAULTS.max };
}
FIXTURE
mkdir -p "$(dirname 'test/alarms.test.js')"
cat > 'test/alarms.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { alarms } from "../src/alarms.js";
import { dashboard } from "../src/dashboard.js";
import { ingest, newState } from "../src/ingest.js";

test("a room that is too warm raises an alarm", () => {
  const state = newState();
  ingest(state, { roomId: "cold-1", at: "2026-03-01T10:00", celsius: 9.2 });
  assert.deepEqual(alarms(state), [{ roomId: "cold-1", kind: "too warm", celsius: 9.2, limit: 8 }]);
});

test("a room inside its limits is quiet", () => {
  const state = newState();
  ingest(state, { roomId: "cold-3", at: "2026-03-01T10:00", celsius: 3.5 });
  assert.deepEqual(alarms(state), []);
});

test("the dashboard keeps the last value when the probe sends nothing", () => {
  const state = newState();
  ingest(state, { roomId: "cold-3", at: "2026-03-01T10:00", celsius: 3.5 });
  ingest(state, { roomId: "cold-3", at: "2026-03-01T10:05", celsius: null });
  assert.equal(dashboard(state)[1], "Vegetables: 3.5 °C");
  assert.equal(dashboard(state)[0], "Dairy: no signal");
});
FIXTURE
mkdir -p "$(dirname 'test/report.test.js')"
cat > 'test/report.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { ingest, newState } from "../src/ingest.js";
import { dailyReport } from "../src/report.js";

test("the report has the lowest, highest and average temperature", () => {
  const state = newState();
  ingest(state, { roomId: "cold-1", at: "2026-03-01T10:00", celsius: 4 });
  ingest(state, { roomId: "cold-1", at: "2026-03-01T10:05", celsius: null });
  ingest(state, { roomId: "cold-1", at: "2026-03-01T10:10", celsius: 5 });
  assert.deepEqual(dailyReport(state, "cold-1", "2026-03-01"), {
    roomId: "cold-1", date: "2026-03-01", readings: 2, lowest: 4, highest: 5, average: 4.5,
  });
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
