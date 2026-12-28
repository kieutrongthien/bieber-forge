set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Meter sync

Sends the readings of our smart electricity meters to the grid operator every night. The rules of the operator are in `docs/grid-api.md`.

- `data/readings.json` has the readings of all days, sorted by `seq`. A meter sends several readings a day.
- `data/state.json` has `lastSeq`. The job starts behind it. A reading up to `lastSeq` is never looked at again.
- The job starts at 1:00. At 6:00 the server is switched off for its backup, whether the job is done or not. The next night the job goes on behind `lastSeq`.
- Readings that the operator refuses are printed at the end, and Petra looks at them by hand.

Tests: `npm test`
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "meter-sync", "private": true, "type": "module", "scripts": { "night": "node bin/night.js", "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'bin/night.js')"
cat > 'bin/night.js' <<'FIXTURE'
import fs from "node:fs/promises";
import { gridApi } from "../src/api.js";
import { fileState } from "../src/state.js";
import { syncReadings } from "../src/sync.js";

const readings = JSON.parse(await fs.readFile("data/readings.json", "utf8"));
const api = gridApi({ url: process.env.GRID_URL, key: process.env.GRID_KEY });
const { sent, refused } = await syncReadings({ readings, api, state: fileState("data/state.json") });
console.log(`${sent} sent, ${refused.length} refused`);
for (const { seq, meterId, reason } of refused) console.log(`${seq} ${meterId}: ${reason}`);
FIXTURE
mkdir -p "$(dirname 'data/readings.json')"
cat > 'data/readings.json' <<'FIXTURE'
[
  { "seq": 1, "meterId": "m-100", "at": "2026-05-04T00:00", "kwh": 5120.4 },
  { "seq": 2, "meterId": "m-101", "at": "2026-05-04T00:00", "kwh": 871.0 },
  { "seq": 3, "meterId": "m-100", "at": "2026-05-04T06:00", "kwh": 5121.9 },
  { "seq": 4, "meterId": "m-101", "at": "2026-05-04T06:00", "kwh": 871.3 }
]
FIXTURE
mkdir -p "$(dirname 'docs/grid-api.md')"
cat > 'docs/grid-api.md' <<'FIXTURE'
# API of the grid operator (short version)

`POST /readings` takes one reading: `{ meterId, at, kwh }`. An answer takes about 300 ms.

- At most 8 requests at the same time for each customer. If there are more, the key is locked for 24 hours.
- The readings of one meter have to arrive in the order of their time. A reading that arrives after a newer one of the same meter is dropped. The answer is still 200.
- The same reading may be sent twice, the second one changes nothing.
- 422: the reading is refused, for example because the meter is not known.
FIXTURE
mkdir -p "$(dirname 'src/api.js')"
cat > 'src/api.js' <<'FIXTURE'
/** The client of the grid operator. send throws when the operator refuses a reading. */
export function gridApi({ url, key }) {
  return {
    async send({ meterId, at, kwh }) {
      const response = await fetch(`${url}/readings`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ meterId, at, kwh }),
      });
      if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
    },
  };
}
FIXTURE
mkdir -p "$(dirname 'src/state.js')"
cat > 'src/state.js' <<'FIXTURE'
import fs from "node:fs/promises";

/** Remembers in a file how far the job is. */
export function fileState(path) {
  return {
    async load() {
      try {
        return JSON.parse(await fs.readFile(path, "utf8")).lastSeq;
      } catch (error) {
        if (error.code === "ENOENT") return 0;
        throw error;
      }
    },
    async save(lastSeq) {
      await fs.writeFile(`${path}.new`, JSON.stringify({ lastSeq }));
      await fs.rename(`${path}.new`, path);
    },
  };
}
FIXTURE
mkdir -p "$(dirname 'src/sync.js')"
cat > 'src/sync.js' <<'FIXTURE'
/**
 * Sends all readings behind the saved state.
 * readings: [{ seq, meterId, at, kwh }], sorted by seq, which is also the order of time.
 * Returns { sent, refused: [{ seq, meterId, reason }] }.
 */
export async function syncReadings({ readings, api, state }) {
  const lastSeq = await state.load();
  const refused = [];
  let sent = 0;
  for (const reading of readings) {
    if (reading.seq <= lastSeq) continue;
    try {
      await api.send(reading);
      sent += 1;
    } catch (error) {
      refused.push({ seq: reading.seq, meterId: reading.meterId, reason: error.message });
    }
    await state.save(reading.seq);
  }
  return { sent, refused };
}
FIXTURE
mkdir -p "$(dirname 'test/sync.test.js')"
cat > 'test/sync.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { syncReadings } from "../src/sync.js";

const memoryState = (lastSeq = 0) => ({
  lastSeq,
  async load() { return this.lastSeq; },
  async save(seq) { this.lastSeq = seq; },
});
const readings = [1, 2, 3].map((seq) => ({ seq, meterId: `m-${seq}`, at: "2026-05-04T00:00", kwh: seq }));

test("sends only what is behind the saved state", async () => {
  const seen = [];
  const state = memoryState(1);
  const result = await syncReadings({ readings, state, api: { send: async (r) => { seen.push(r.seq); } } });
  assert.deepEqual(seen.sort(), [2, 3]);
  assert.deepEqual(result, { sent: 2, refused: [] });
  assert.equal(state.lastSeq, 3);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
