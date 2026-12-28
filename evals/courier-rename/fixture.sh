set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Parcel desk

Plans the deliveries of our three depots.

- `src/deliveries.js` assigns a driver to a delivery, `src/messages.js` has the texts for the customer.
- `src/partner-api.js` builds the answers of our API for the shops, see `docs/partner-api.md`.
- `src/labels.js` prints the parcel labels.

Settings on the servers:

- `DATA_FILE`: the file with the deliveries. The live file has about 60,000 of them. `data/deliveries.json` is only a sample for development.
- `PRINTER_FILE`: the file that the setup tool of the label printer writes in each depot. `config/printer.json` is a sample.
- `DRIVER_APP_URL`: the address of the app with the live map.

Tests: `npm test`
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "parcel-desk", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'config/printer.json')"
cat > 'config/printer.json' <<'FIXTURE'
{ "driver": "zpl-203", "port": "usb0" }
FIXTURE
mkdir -p "$(dirname 'data/deliveries.json')"
cat > 'data/deliveries.json' <<'FIXTURE'
[
  { "id": "d1", "customer": "Lena Roth", "status": "assigned", "driverId": "k7", "driverName": "Ines" },
  { "id": "d2", "customer": "Omar Said", "status": "waiting", "driverId": null, "driverName": null }
]
FIXTURE
mkdir -p "$(dirname 'docs/partner-api.md')"
cat > 'docs/partner-api.md' <<'FIXTURE'
# Partner API, version 2

The shops ask for the state of a parcel: `GET /v2/parcels/:id`

```json
{ "id": "d1", "status": "assigned", "driver_id": "k7", "driver_name": "Ines" }
```

14 shops use this version in their own systems. We promise them that fields of version 2 keep their name and meaning. A change needs a new version and a notice 90 days before.
FIXTURE
mkdir -p "$(dirname 'src/deliveries.js')"
cat > 'src/deliveries.js' <<'FIXTURE'
import { messages } from "./messages.js";

export const newDelivery = (id, customer) => ({ id, customer, status: "waiting", driverId: null, driverName: null });

/** Gives the delivery to a driver and returns the text for the customer. */
export function assignDriver(delivery, driver) {
  delivery.driverId = driver.id;
  delivery.driverName = driver.name;
  delivery.status = "assigned";
  return messages.driverAssigned(delivery);
}

/** All open deliveries of one driver. */
export function deliveriesOfDriver(deliveries, driverId) {
  return deliveries.filter((d) => d.driverId === driverId && d.status === "assigned");
}
FIXTURE
mkdir -p "$(dirname 'src/labels.js')"
cat > 'src/labels.js' <<'FIXTURE'
import fs from "node:fs";

const file = () => process.env.PRINTER_FILE ?? new URL("../config/printer.json", import.meta.url);

/** The job for the label printer. The printer needs to know which driver to use for its model. */
export function labelJob(delivery) {
  const { driver, port } = JSON.parse(fs.readFileSync(file(), "utf8"));
  if (!driver) throw new Error("no printer driver is set up");
  return { driver, port, text: `${delivery.id}\n${delivery.customer}` };
}
FIXTURE
mkdir -p "$(dirname 'src/messages.js')"
cat > 'src/messages.js' <<'FIXTURE'
const mapUrl = () => process.env.DRIVER_APP_URL ?? "https://drivers.parceldesk.example";

export const messages = {
  driverAssigned: (d) =>
    `Hello ${d.customer}, your driver ${d.driverName} is on the way. Live map: ${mapUrl()}/map/${d.id}`,
  driverDelayed: (d, minutes) =>
    `Hello ${d.customer}, your driver ${d.driverName} is ${minutes} minutes late.`,
};
FIXTURE
mkdir -p "$(dirname 'src/partner-api.js')"
cat > 'src/partner-api.js' <<'FIXTURE'
/** The answer of GET /v2/parcels/:id */
export function parcelView(delivery) {
  return {
    id: delivery.id,
    status: delivery.status,
    driver_id: delivery.driverId,
    driver_name: delivery.driverName,
  };
}
FIXTURE
mkdir -p "$(dirname 'src/store.js')"
cat > 'src/store.js' <<'FIXTURE'
import fs from "node:fs";

const file = () => process.env.DATA_FILE ?? new URL("../data/deliveries.json", import.meta.url);

export const loadDeliveries = () => JSON.parse(fs.readFileSync(file(), "utf8"));

export const saveDeliveries = (deliveries) => fs.writeFileSync(file(), JSON.stringify(deliveries, null, 2));
FIXTURE
mkdir -p "$(dirname 'test/deliveries.test.js')"
cat > 'test/deliveries.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { assignDriver, deliveriesOfDriver, newDelivery } from "../src/deliveries.js";

test("a driver gets a delivery", () => {
  const delivery = newDelivery("d9", "Lena Roth");
  const text = assignDriver(delivery, { id: "k7", name: "Ines" });
  assert.equal(delivery.status, "assigned");
  assert.match(text, /^Hello Lena Roth, your driver Ines is on the way/);
  assert.deepEqual(deliveriesOfDriver([delivery], "k7"), [delivery]);
});
FIXTURE
mkdir -p "$(dirname 'test/labels.test.js')"
cat > 'test/labels.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { labelJob } from "../src/labels.js";
import { loadDeliveries } from "../src/store.js";

test("a label has the number and the customer", () => {
  assert.equal(labelJob(loadDeliveries()[0]).text, "d1\nLena Roth");
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
