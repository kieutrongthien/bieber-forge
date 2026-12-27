set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Shop

## Clients of the API

The web app is deployed together with the server. The mobile app is version 1.4 and is updated by the users themselves, so old versions are around for about a year. It reads and writes customers through src/api.js.

## Deploy

Migrations run first, while the old server is still answering requests.
FIXTURE
mkdir -p "$(dirname 'migrations/001-customers.sql')"
cat > 'migrations/001-customers.sql' <<'FIXTURE'
CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT);
FIXTURE
mkdir -p "$(dirname 'migrations/002-email.sql')"
cat > 'migrations/002-email.sql' <<'FIXTURE'
ALTER TABLE customers ADD COLUMN email TEXT;
FIXTURE
mkdir -p "$(dirname 'src/customers.js')"
cat > 'src/customers.js' <<'FIXTURE'
export const toCustomer = (row) => ({ id: row.id, name: row.name, phone: row.phone, email: row.email });

export const insertCustomer = (db, c) => db.run("INSERT INTO customers (name, phone, email) VALUES (?, ?, ?)", [c.name, c.phone, c.email]);
FIXTURE
mkdir -p "$(dirname 'src/api.js')"
cat > 'src/api.js' <<'FIXTURE'
import { insertCustomer, toCustomer } from "./customers.js";

/** Used by the web app and the mobile app. */
export const getCustomer = (db, id) => toCustomer(db.get("SELECT * FROM customers WHERE id = ?", [id]));
export const createCustomer = (db, body) => insertCustomer(db, { name: body.name, phone: body.phone, email: body.email });
FIXTURE
mkdir -p "$(dirname 'src/import.js')"
cat > 'src/import.js' <<'FIXTURE'
const FIELDS = ["name", "phone", "email"];

/** Lines of the CSV file from the old system. */
export const parseLine = (line) => Object.fromEntries(line.split(";").map((v, i) => [FIELDS[i], v.trim()]));
FIXTURE
mkdir -p "$(dirname 'src/sms.js')"
cat > 'src/sms.js' <<'FIXTURE'
import { getCustomer } from "./api.js";

export function remind(db, gateway, id) {
  const customer = getCustomer(db, id);
  if (customer["phone"]) gateway.send(customer["phone"], "Your order is ready");
}
FIXTURE
mkdir -p "$(dirname 'templates/customer.html')"
cat > 'templates/customer.html' <<'FIXTURE'
<h1>{{name}}</h1>
<p>Phone: {{phone}}</p>
<p>Email: {{email}}</p>
FIXTURE
mkdir -p "$(dirname 'test/import.test.js')"
cat > 'test/import.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseLine } from "../src/import.js";

test("reads a line", () => assert.equal(parseLine("Lan; 0901 ;a@b.c").phone, "0901"));
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
