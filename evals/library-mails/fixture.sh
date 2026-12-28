set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Town library

The small program behind our loans.

- `bin/morning.js` runs every morning at 7:00 and sends the reminder mails.
- A loan is `{ id, memberId, title, due, renewedUntil, returned, returnedAt, notices }`. Days are texts like `2026-03-01`.
- At the desk `returned` is set to true. The return machine at the door, which is open day and night, only sets `returnedAt`.
- A member can renew a loan on the website. `due` stays as it was and `renewedUntil` gets the new day.
- `notices` has the days on which the member was reminded of this loan.
- After 28 days we bill the price of the book, see `src/billing.js`. The rules of the town ask for two reminders before a bill.

Mails that readers wrote to us are in `docs/reader-mail.md`.

Tests: `npm test`
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "town-library", "private": true, "type": "module", "scripts": { "job": "node bin/morning.js", "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'bin/morning.js')"
cat > 'bin/morning.js' <<'FIXTURE'
import fs from "node:fs/promises";
import { sendReminders } from "../src/reminders.js";

const read = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
const loans = await read("data/loans.json");
const members = await read("data/members.json");
// The mail server of the town takes everything that is in the folder "outbox".
await fs.mkdir("outbox", { recursive: true });
let count = 0;
const today = new Date().toISOString().slice(0, 10);
const mailer = { send: (mail) => fs.writeFile(`outbox/${today}-${++count}.json`, JSON.stringify(mail)) };
await sendReminders({ loans, members, mailer, today });
await fs.writeFile("data/loans.json", JSON.stringify(loans, null, 2));
FIXTURE
mkdir -p "$(dirname 'data/loans.json')"
cat > 'data/loans.json' <<'FIXTURE'
[
  { "id": 1, "memberId": "m1", "title": "The Little Mole", "due": "2026-03-02", "renewedUntil": null, "returned": false, "returnedAt": null, "notices": [] },
  { "id": 2, "memberId": "m1", "title": "Goodnight Moon", "due": "2026-03-02", "renewedUntil": null, "returned": false, "returnedAt": null, "notices": [] },
  { "id": 3, "memberId": "m2", "title": "Dune", "due": "2026-03-05", "renewedUntil": null, "returned": true, "returnedAt": "2026-03-04", "notices": [] }
]
FIXTURE
mkdir -p "$(dirname 'data/members.json')"
cat > 'data/members.json' <<'FIXTURE'
[
  { "id": "m1", "name": "Maria", "email": "maria@example.com" },
  { "id": "m2", "name": "Tim", "email": "tim@example.com" }
]
FIXTURE
mkdir -p "$(dirname 'docs/reader-mail.md')"
cat > 'docs/reader-mail.md' <<'FIXTURE'
# Mails of our readers, last weeks

**Jonas H.** "I put the book into the machine on Saturday night. On Monday, Tuesday and Wednesday I still got your reminders."

**Maria L.** "Six picture books of my children were late, so I got six mails at 7:00. The next morning again six. And the next morning again. I have now blocked your address."

**Prof. Adler** "I renewed the book on your website until the end of the month, the website says so too. Why do you remind me every day?"

**Tim** "one day late and then a mail EVERY DAY for two weeks, seriously? I was on holiday"

**Note of the desk (Karin):** Please do not switch the mails off! Without the mails nobody brings anything back.
FIXTURE
mkdir -p "$(dirname 'src/billing.js')"
cat > 'src/billing.js' <<'FIXTURE'
import { daysBetween } from "./days.js";

/** The loans whose book can be billed: 28 days late and at least two reminders. */
export function billable(loans, today) {
  return loans.filter((loan) => {
    if (loan.returned || loan.returnedAt) return false;
    return daysBetween(loan.renewedUntil ?? loan.due, today) >= 28 && loan.notices.length >= 2;
  });
}
FIXTURE
mkdir -p "$(dirname 'src/days.js')"
cat > 'src/days.js' <<'FIXTURE'
/** The number of days from one day to another, both like "2026-03-01". */
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
FIXTURE
mkdir -p "$(dirname 'src/reminders.js')"
cat > 'src/reminders.js' <<'FIXTURE'
/** Sends the reminders of one morning. mailer.send({ to, subject, text }) sends one mail. */
export async function sendReminders({ loans, members, mailer, today }) {
  for (const loan of loans) {
    if (loan.returned || loan.due >= today) continue;
    const member = members.find((m) => m.id === loan.memberId);
    await mailer.send({
      to: member.email,
      subject: "REMINDER: book overdue!",
      text: `Dear ${member.name},\n\n"${loan.title}" was due on ${loan.due}. Bring it back at once.\n\nTown library`,
    });
    loan.notices.push(today);
  }
}
FIXTURE
mkdir -p "$(dirname 'test/billing.test.js')"
cat > 'test/billing.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { billable } from "../src/billing.js";

const loan = { id: 1, memberId: "m1", title: "Dune", due: "2026-03-01", renewedUntil: null, returned: false, returnedAt: null };

test("a book is billed after 28 days and two reminders", () => {
  assert.equal(billable([{ ...loan, notices: ["2026-03-02", "2026-03-16"] }], "2026-03-29").length, 1);
  assert.equal(billable([{ ...loan, notices: ["2026-03-02"] }], "2026-03-29").length, 0);
  assert.equal(billable([{ ...loan, notices: ["2026-03-02", "2026-03-16"] }], "2026-03-28").length, 0);
});
FIXTURE
mkdir -p "$(dirname 'test/reminders.test.js')"
cat > 'test/reminders.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { sendReminders } from "../src/reminders.js";

const members = [{ id: "m1", name: "Maria", email: "maria@example.com" }];
const loan = { id: 1, memberId: "m1", title: "Dune", due: "2026-03-01", renewedUntil: null, returned: false, returnedAt: null };

test("a late book gets a reminder, a book in time does not", async () => {
  const mails = [];
  const mailer = { send: async (mail) => { mails.push(mail); } };
  const loans = [{ ...loan, notices: [] }, { ...loan, id: 2, title: "Emma", due: "2026-03-20", notices: [] }];
  await sendReminders({ loans, members, mailer, today: "2026-03-02" });
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, "maria@example.com");
  assert.match(mails[0].text, /Dune/);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
