set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Pharmacy stock

The stock of our pharmacy with its picking robot.

- `pharmacy/stock.py` the data and `free_quantity(stock, batch)`, raises `OutOfStock`
- `pharmacy/reserve.py` `reserve(stock, prescription, batch_id)` puts boxes aside for a prescription
- `pharmacy/delivery.py` `receive(stock, ...)` new boxes from the wholesaler
- `pharmacy/labels.py` the label on the bag of a customer

A prescription is a dict `{"id": "rx-1", "product": "amoxicillin-500", "quantity": 2, "days": 7}`: two boxes, to be
taken over 7 days beginning today. `today` is a `datetime.date`.

The rules for the shelf are in `docs/shelf.md`. Run the tests with `python3 -m unittest`.
FIXTURE
mkdir -p "$(dirname 'data/stock.json')"
cat > 'data/stock.json' <<'FIXTURE'
{
  "batches": [
    { "id": "A17", "product": "amoxicillin-500", "quantity": 12, "expires": "2027-04", "state": "ok" },
    { "id": "A21", "product": "amoxicillin-500", "quantity": 5, "expires": "2027-02-28", "state": "ok" },
    { "id": "B02", "product": "ibuprofen-400", "quantity": 40, "expires": "2028-01", "state": "ok" },
    { "id": "B03", "product": "ibuprofen-400", "quantity": 9, "expires": "2027-06-30", "state": "blocked" }
  ],
  "reservations": [{ "batch": "A21", "prescription": "rx-900", "quantity": 2 }]
}
FIXTURE
mkdir -p "$(dirname 'docs/shelf.md')"
cat > 'docs/shelf.md' <<'FIXTURE'
# Rules for the shelf

**Expiry.** The wholesalers print either a day (`2026-12-15`) or only a month (`2026-12`) on the box. A box can be used up
to and including the printed day. With only a month it is good until the end of that month.

**Customers.** Nobody may still be taking a medicine after it has expired. What we hand over has to be good on the last day of
the treatment.

**Blocked batches.** When a producer calls a batch back we set its state to `blocked`. It stays on the shelf until it is
collected.

**Reservations.** When a customer calls we put boxes aside for the prescription. They stay in their place on the shelf
and in the quantity of the batch, but they are for this customer alone. The reservation ends when the customer has got the boxes.

**Partial quantities.** We never hand over a part of a prescription. If there is not enough, the customer gets nothing now
and we order.
FIXTURE
mkdir -p "$(dirname 'pharmacy/__init__.py')"
cat > 'pharmacy/__init__.py' <<'FIXTURE'
"""The stock of the pharmacy."""
FIXTURE
mkdir -p "$(dirname 'pharmacy/delivery.py')"
cat > 'pharmacy/delivery.py' <<'FIXTURE'
def receive(stock, batch_id, product, quantity, expires):
    """New boxes from the wholesaler. expires is the text on the box."""
    for batch in stock["batches"]:
        if batch["id"] == batch_id:
            batch["quantity"] += quantity
            return batch
    batch = {"id": batch_id, "product": product, "quantity": quantity, "expires": expires, "state": "ok"}
    stock["batches"].append(batch)
    return batch
FIXTURE
mkdir -p "$(dirname 'pharmacy/labels.py')"
cat > 'pharmacy/labels.py' <<'FIXTURE'
from datetime import timedelta


def bag_label(prescription, today):
    last = today + timedelta(days=prescription["days"] - 1)
    return f"{prescription['id']}: {prescription['quantity']} x {prescription['product']}, until {last:%d.%m.%Y}"
FIXTURE
mkdir -p "$(dirname 'pharmacy/reserve.py')"
cat > 'pharmacy/reserve.py' <<'FIXTURE'
from pharmacy.stock import OutOfStock, find_batch, free_quantity


def reserve(stock, prescription, batch_id):
    """Puts the boxes for a prescription aside in a batch."""
    batch = find_batch(stock, batch_id)
    if batch["state"] != "ok" or free_quantity(stock, batch) < prescription["quantity"]:
        raise OutOfStock(prescription["product"])
    stock["reservations"].append(
        {"batch": batch_id, "prescription": prescription["id"], "quantity": prescription["quantity"]}
    )
FIXTURE
mkdir -p "$(dirname 'pharmacy/stock.py')"
cat > 'pharmacy/stock.py' <<'FIXTURE'
import json
from pathlib import Path

DATA = Path(__file__).parent.parent / "data" / "stock.json"


class OutOfStock(Exception):
    """There is not enough of a product."""


def load(path=DATA):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def find_batch(stock, batch_id):
    return next(batch for batch in stock["batches"] if batch["id"] == batch_id)


def free_quantity(stock, batch):
    """How many boxes of a batch are not reserved for anybody."""
    held = sum(r["quantity"] for r in stock["reservations"] if r["batch"] == batch["id"])
    return batch["quantity"] - held
FIXTURE
mkdir -p "$(dirname 'tests/__init__.py')"
cat > 'tests/__init__.py' <<'FIXTURE'

FIXTURE
mkdir -p "$(dirname 'tests/test_stock.py')"
cat > 'tests/test_stock.py' <<'FIXTURE'
import unittest
from datetime import date

from pharmacy.delivery import receive
from pharmacy.labels import bag_label
from pharmacy.reserve import reserve
from pharmacy.stock import OutOfStock, find_batch, free_quantity, load

RX = {"id": "rx-1", "product": "amoxicillin-500", "quantity": 3, "days": 7}


class StockTest(unittest.TestCase):
    def setUp(self):
        self.stock = load()

    def test_reserved_boxes_are_not_free(self):
        self.assertEqual(free_quantity(self.stock, find_batch(self.stock, "A21")), 3)
        reserve(self.stock, RX, "A21")
        self.assertEqual(free_quantity(self.stock, find_batch(self.stock, "A21")), 0)
        with self.assertRaises(OutOfStock):
            reserve(self.stock, RX, "A21")

    def test_delivery(self):
        receive(self.stock, "A17", "amoxicillin-500", 8, "2027-04")
        receive(self.stock, "C01", "cetirizine-10", 20, "2027-09")
        self.assertEqual(find_batch(self.stock, "A17")["quantity"], 20)
        self.assertEqual(find_batch(self.stock, "C01")["state"], "ok")

    def test_label(self):
        self.assertEqual(bag_label(RX, date(2026, 12, 1)), "rx-1: 3 x amoxicillin-500, until 07.12.2026")
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
