set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# museum-loans

Which objects of our museum are lent to other museums.

- `src/store.js` `createStore(data)` holds the objects and loans. Everything else gets the store as its first argument
  and uses only its methods, so that we can put another store in its place
- `src/lend.js` `lend(store, objectId, museum, until)`, `giveBack(store, loanId)`, `giveBackAll(store, museum)`
- `src/lists.js` `available(store)`, `overdue(store, today)`
- `src/labels.js` `labelFor(store, objectId)` the text next to an object
- `src/server.js` the web server for the four registrars, `startServer(store, port)`
- `bin/desk.js` prints the lists

The four registrars work at the same time, and a museum that borrows often sends its requests with a program.
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "museum-loans", "private": true, "type": "module", "scripts": { "test": "node --test", "desk": "node bin/desk.js" } }
FIXTURE
mkdir -p "$(dirname 'bin/desk.js')"
cat > 'bin/desk.js' <<'FIXTURE'
import { readFileSync } from "node:fs";
import { available, overdue } from "../src/lists.js";
import { createStore } from "../src/store.js";

const store = createStore(JSON.parse(readFileSync(new URL("../data/museum.json", import.meta.url), "utf8")));
const today = process.argv[2] ?? new Date().toISOString().slice(0, 10);
console.log("In the house:");
for (const object of available(store)) console.log(`  ${object.title} (room ${object.room})`);
console.log("Overdue:");
for (const loan of overdue(store, today)) console.log(`  ${loan.title}, ${loan.museum}, ${loan.until}`);
FIXTURE
mkdir -p "$(dirname 'data/museum.json')"
cat > 'data/museum.json' <<'FIXTURE'
{
  "objects": [
    { "id": "o-1", "title": "Bronze horse", "room": 3 },
    { "id": "o-2", "title": "Blue vase", "room": 1 },
    { "id": "o-3", "title": "Map of the coast", "room": 2 },
    { "id": "o-4", "title": "Silver cup", "room": 1 }
  ],
  "loans": [
    { "id": "L-1", "objectId": "o-2", "museum": "Aarhus", "until": "2026-11-30", "back": false },
    { "id": "L-2", "objectId": "o-4", "museum": "Ghent", "until": "2027-03-31", "back": false }
  ],
  "lastNumber": 2
}
FIXTURE
mkdir -p "$(dirname 'src/labels.js')"
cat > 'src/labels.js' <<'FIXTURE'
const roomText = (store, objectId) => `Room ${store.object(objectId).room}`;

const whereText = (store, objectId) => {
  try {
    const loan = store.openLoanOf(objectId);
    return loan ? `On loan to ${loan.museum}` : roomText(store, objectId);
  } catch {
    return "Not on display";
  }
};

const titleText = (store, objectId) => {
  try {
    return store.object(objectId).title;
  } catch {
    return "Unknown object";
  }
};

/** The text next to an object. Visitors never see an error. */
export function labelFor(store, objectId) {
  return `${titleText(store, objectId)}\n${whereText(store, objectId)}`;
}
FIXTURE
mkdir -p "$(dirname 'src/lend.js')"
cat > 'src/lend.js' <<'FIXTURE'
export class NotAvailable extends Error {}

/** Lends an object to a museum and returns the loan. */
export function lend(store, objectId, museum, until) {
  const object = store.object(objectId);
  if (store.openLoanOf(objectId)) throw new NotAvailable(`${object.title} is already lent`);
  const number = store.lastNumber() + 1;
  store.setLastNumber(number);
  const loan = { id: `L-${number}`, objectId, museum, until, back: false };
  store.saveLoan(loan);
  store.note(`${loan.id} out: ${object.title} to ${museum}`);
  return loan;
}

/** An object is back. */
export function giveBack(store, loanId) {
  const loan = store.loans().find((l) => l.id === loanId);
  if (!loan || loan.back) return false;
  store.saveLoan({ ...loan, back: true });
  store.note(`${loan.id} back: ${store.object(loan.objectId).title}`);
  return true;
}

/** Everything that a museum has is back, for example when a truck arrives. Returns how many. */
export function giveBackAll(store, museum) {
  let count = 0;
  store.loans().forEach((loan) => {
    if (loan.museum === museum && giveBack(store, loan.id)) count += 1;
  });
  return count;
}
FIXTURE
mkdir -p "$(dirname 'src/lists.js')"
cat > 'src/lists.js' <<'FIXTURE'
/** The objects that are in the house, sorted by title. */
export function available(store) {
  return store
    .objects()
    .filter((object) => !store.openLoanOf(object.id))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** The loans that should be back, the longest overdue first: [{ title, museum, until }] */
export function overdue(store, today) {
  return store
    .loans()
    .filter((loan) => !loan.back && loan.until < today)
    .sort((a, b) => (a.until < b.until ? -1 : 1))
    .map((loan) => ({ title: store.object(loan.objectId).title, museum: loan.museum, until: loan.until }));
}
FIXTURE
mkdir -p "$(dirname 'src/server.js')"
cat > 'src/server.js' <<'FIXTURE'
import { createServer } from "node:http";
import { lend, NotAvailable } from "./lend.js";
import { available, overdue } from "./lists.js";

const send = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};

/**
 * GET /available, GET /overdue?today=2026-12-01, POST /lend?object=o-1&museum=Ghent&until=2027-01-31
 * Returns the http.Server.
 */
export function startServer(store, port) {
  return createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    const get = (name) => url.searchParams.get(name);
    try {
      if (url.pathname === "/available") send(response, 200, available(store));
      else if (url.pathname === "/overdue") send(response, 200, overdue(store, get("today")));
      else if (url.pathname === "/lend" && request.method === "POST") send(response, 201, lend(store, get("object"), get("museum"), get("until")));
      else send(response, 404, { error: "not found" });
    } catch (error) {
      send(response, error instanceof NotAvailable ? 409 : 400, { error: error.message });
    }
  }).listen(port);
}
FIXTURE
mkdir -p "$(dirname 'src/store.js')"
cat > 'src/store.js' <<'FIXTURE'
/** Holds the data in memory. All other code uses only these methods. */
export function createStore(data) {
  const { objects, loans, lastNumber } = structuredClone(data);
  let number = lastNumber;
  const journal = [];
  return {
    objects() {
      return objects.map((object) => ({ ...object }));
    },
    object(id) {
      const object = objects.find((o) => o.id === id);
      if (!object) throw new Error(`there is no object ${id}`);
      return { ...object };
    },
    loans() {
      return loans.map((loan) => ({ ...loan }));
    },
    openLoanOf(objectId) {
      const loan = loans.find((l) => l.objectId === objectId && !l.back);
      return loan ? { ...loan } : null;
    },
    saveLoan(loan) {
      const at = loans.findIndex((l) => l.id === loan.id);
      if (at === -1) loans.push({ ...loan });
      else loans[at] = { ...loan };
    },
    lastNumber() {
      return number;
    },
    setLastNumber(value) {
      number = value;
    },
    /** The journal for the insurance: a line for each thing that happened. */
    note(line) {
      journal.push(line);
    },
    journal() {
      return [...journal];
    },
  };
}
FIXTURE
mkdir -p "$(dirname 'test/loans.test.js')"
cat > 'test/loans.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { labelFor } from "../src/labels.js";
import { giveBackAll, lend, NotAvailable } from "../src/lend.js";
import { available, overdue } from "../src/lists.js";
import { createStore } from "../src/store.js";

const data = JSON.parse(readFileSync(new URL("../data/museum.json", import.meta.url), "utf8"));

test("lends an object once", () => {
  const store = createStore(data);
  assert.equal(lend(store, "o-1", "Lyon", "2027-05-31").id, "L-3");
  assert.throws(() => lend(store, "o-1", "Ghent", "2027-05-31"), NotAvailable);
  assert.deepEqual(store.journal(), ["L-3 out: Bronze horse to Lyon"]);
});

test("the lists", () => {
  const store = createStore(data);
  assert.deepEqual(available(store).map((o) => o.title), ["Bronze horse", "Map of the coast"]);
  assert.deepEqual(overdue(store, "2026-12-01"), [{ title: "Blue vase", museum: "Aarhus", until: "2026-11-30" }]);
});

test("a truck comes back", () => {
  const store = createStore(data);
  assert.equal(giveBackAll(store, "Aarhus"), 1);
  assert.deepEqual(store.journal(), ["L-1 back: Blue vase"]);
});

test("the label", () => {
  assert.equal(labelFor(createStore(data), "o-1"), "Bronze horse\nRoom 3");
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
