set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# climbing-hall

The system of our climbing hall. All data is in one `db` object, `createDb()` in `src/db.js` shows the lists in it
and `data/sample.json` has an example.

- `src/members.js` `addMember(db, data)`, `findMember(db, id)`
- `src/desk.js` `checkIn(db, code, now)` somebody comes in
- `src/courses.js` `joinCourse`, `freePlaces`
- `src/mail.js` `newsletterAddresses(db)`
- `src/money.js` `paidBy(db, memberId)` what somebody has paid

How we work at the desk is in `docs/desk.md`.
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "climbing-hall", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'data/sample.json')"
cat > 'data/sample.json' <<'FIXTURE'
{
  "members": [
    { "id": "m-1", "name": "Nora Fuchs", "mail": "nora@example.com", "phone": "", "newsletter": true, "bannedUntil": null, "guardianId": null },
    { "id": "m-2", "name": "Nora Fuchs", "mail": "n.fuchs@example.com", "phone": "555 0134", "newsletter": false, "bannedUntil": null, "guardianId": null },
    { "id": "m-3", "name": "Timo Fuchs", "mail": "", "phone": "", "newsletter": false, "bannedUntil": null, "guardianId": "m-2" }
  ],
  "passes": [
    { "id": "p-1", "memberId": "m-2", "boughtAt": "2026-10-02", "entriesLeft": 4 },
    { "id": "p-2", "memberId": "m-1", "boughtAt": "2026-11-20", "entriesLeft": 10 },
    { "id": "p-3", "memberId": "m-3", "boughtAt": "2026-11-20", "entriesLeft": 9 }
  ],
  "visits": [{ "memberId": "m-2", "at": "2026-10-05T16:00:00Z" }, { "memberId": "m-3", "at": "2026-11-21T15:00:00Z" }],
  "payments": [{ "payerId": "m-2", "cents": 9000, "for": "p-1" }, { "payerId": "m-1", "cents": 9000, "for": "p-2" }, { "payerId": "m-2", "cents": 6000, "for": "p-3" }],
  "courses": [{ "id": "c-1", "title": "Lead climbing", "places": 6, "trainerId": "m-1", "participants": ["m-3"] }]
}
FIXTURE
mkdir -p "$(dirname 'docs/desk.md')"
cat > 'docs/desk.md' <<'FIXTURE'
# At the desk

- The app shows the member id as a QR code. The desk scans it and calls `checkIn` with it. The code is saved in
  the phone when somebody signs up and the app never asks for a new one.
- Everybody needs a pass. One entry is taken off the pass that was bought first and still has entries.
- Children need a guardian, who is a member too. We call the guardian when something happens.
- When somebody breaks the safety rules they are banned until a date. The desk does not let them in before that.
- We send the newsletter only to people who said yes. Somebody who said no and still gets one can complain to the
  authority, and last year one person did.
- Courses have a fixed number of places.
FIXTURE
mkdir -p "$(dirname 'src/courses.js')"
cat > 'src/courses.js' <<'FIXTURE'
import { findMember } from "./members.js";

const courseOf = (db, courseId) => db.courses.find((course) => course.id === courseId);

export function freePlaces(db, courseId) {
  const course = courseOf(db, courseId);
  return course.places - course.participants.length;
}

export function joinCourse(db, courseId, memberId) {
  const course = courseOf(db, courseId);
  const member = findMember(db, memberId);
  if (course.participants.includes(member.id)) return false;
  if (freePlaces(db, courseId) === 0) return false;
  course.participants.push(member.id);
  return true;
}
FIXTURE
mkdir -p "$(dirname 'src/db.js')"
cat > 'src/db.js' <<'FIXTURE'
export const createDb = () => ({
  members: [], // { id, name, mail, phone, newsletter, bannedUntil: "2026-12-31" or null, guardianId }
  passes: [], // { id, memberId, boughtAt, entriesLeft }
  visits: [], // { memberId, at }
  payments: [], // { payerId, cents, for }
  courses: [], // { id, title, places, trainerId, participants: [member ids] }
});
FIXTURE
mkdir -p "$(dirname 'src/desk.js')"
cat > 'src/desk.js' <<'FIXTURE'
import { findMember } from "./members.js";

/** Somebody comes in. Returns { ok: true, member } or { ok: false, reason }. */
export function checkIn(db, code, now) {
  const member = findMember(db, code);
  if (member.bannedUntil && now.toISOString().slice(0, 10) < member.bannedUntil) return { ok: false, reason: "banned" };
  const pass = db.passes
    .filter((p) => p.memberId === member.id && p.entriesLeft > 0)
    .sort((a, b) => (a.boughtAt < b.boughtAt ? -1 : 1))[0];
  if (!pass) return { ok: false, reason: "no pass" };
  pass.entriesLeft -= 1;
  db.visits.push({ memberId: member.id, at: now.toISOString() });
  return { ok: true, member };
}
FIXTURE
mkdir -p "$(dirname 'src/mail.js')"
cat > 'src/mail.js' <<'FIXTURE'
/** Everybody who said yes to the newsletter. */
export const newsletterAddresses = (db) => db.members.filter((m) => m.newsletter && m.mail).map((m) => m.mail);
FIXTURE
mkdir -p "$(dirname 'src/members.js')"
cat > 'src/members.js' <<'FIXTURE'
export class UnknownMember extends Error {
  constructor(id) {
    super(`there is no member ${id}`);
    this.name = "UnknownMember";
  }
}

export function addMember(db, data) {
  const number = db.members.reduce((highest, member) => Math.max(highest, Number(member.id.slice(2))), 0) + 1;
  const member = { id: `m-${number}`, name: "", mail: "", phone: "", newsletter: false, bannedUntil: null, guardianId: null, ...data };
  db.members.push(member);
  return member;
}

export function findMember(db, id) {
  const member = db.members.find((m) => m.id === id);
  if (!member) throw new UnknownMember(id);
  return member;
}
FIXTURE
mkdir -p "$(dirname 'src/money.js')"
cat > 'src/money.js' <<'FIXTURE'
export const paidBy = (db, memberId) => db.payments.filter((p) => p.payerId === memberId).reduce((sum, p) => sum + p.cents, 0);
FIXTURE
mkdir -p "$(dirname 'test/desk.test.js')"
cat > 'test/desk.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { freePlaces, joinCourse } from "../src/courses.js";
import { checkIn } from "../src/desk.js";
import { newsletterAddresses } from "../src/mail.js";
import { addMember, UnknownMember } from "../src/members.js";
import { paidBy } from "../src/money.js";

const sample = () => JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));

test("an entry is taken off the pass", () => {
  const db = sample();
  assert.equal(checkIn(db, "m-1", new Date("2026-12-01T10:00:00Z")).ok, true);
  assert.equal(db.passes[1].entriesLeft, 9);
});

test("a banned member does not get in", () => {
  const db = sample();
  db.members[0].bannedUntil = "2027-01-01";
  assert.deepEqual(checkIn(db, "m-1", new Date("2026-12-01T10:00:00Z")), { ok: false, reason: "banned" });
});

test("an unknown code is an error", () => {
  assert.throws(() => checkIn(sample(), "m-99", new Date()), UnknownMember);
});

test("courses, newsletter and payments", () => {
  const db = sample();
  assert.equal(joinCourse(db, "c-1", "m-2"), true);
  assert.equal(joinCourse(db, "c-1", "m-2"), false);
  assert.equal(freePlaces(db, "c-1"), 4);
  assert.deepEqual(newsletterAddresses(db), ["nora@example.com"]);
  assert.equal(paidBy(db, "m-2"), 15000);
  assert.equal(addMember(db, { name: "Kim" }).id, "m-4");
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
