set -eu
mkdir -p "$(dirname '.gitignore')"
cat > '.gitignore' <<'FIXTURE'
__pycache__/
FIXTURE
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Invoices

The invoices of our heating company. All amounts are cents.

- `billing/invoice.py`: an invoice with its payments.
- `billing/dates.py`: every due day that a customer gets from us is a working day. If it falls on a Saturday or Sunday, it moves to Monday.
- `billing/dunning.py`: runs every night and makes the letters for customers who are late.
- `billing/store.py`: saves the invoices as JSON. The nightly run and the office both work with the saved file.

Tests: `python3 -m unittest`
FIXTURE
mkdir -p "$(dirname 'billing/__init__.py')"
: > 'billing/__init__.py'
mkdir -p "$(dirname 'billing/dates.py')"
cat > 'billing/dates.py' <<'FIXTURE'
from datetime import timedelta


def working_day(day):
    """The day itself, or the Monday after it when it is on a weekend."""
    while day.weekday() >= 5:
        day += timedelta(days=1)
    return day
FIXTURE
mkdir -p "$(dirname 'billing/dunning.py')"
cat > 'billing/dunning.py' <<'FIXTURE'
def letters(invoices, today):
    """One letter for each invoice that is late: {invoice, customer, cents}."""
    return [
        {"invoice": invoice.number, "customer": invoice.customer, "cents": invoice.open}
        for invoice in invoices
        if invoice.open > 0 and invoice.due < today
    ]
FIXTURE
mkdir -p "$(dirname 'billing/invoice.py')"
cat > 'billing/invoice.py' <<'FIXTURE'
from dataclasses import dataclass, field
from datetime import date, timedelta

from .dates import working_day


@dataclass
class Payment:
    day: date
    cents: int


@dataclass
class Invoice:
    number: str
    customer: str
    total: int
    due: date
    payments: list[Payment] = field(default_factory=list)

    @property
    def open(self):
        """What the customer still has to pay."""
        return self.total - sum(payment.cents for payment in self.payments)


def new_invoice(number, customer, total, day):
    """An invoice is due 14 days after it was written."""
    return Invoice(number, customer, total, working_day(day + timedelta(days=14)))


def add_payment(invoice, day, cents):
    if not 0 < cents <= invoice.open:
        raise ValueError("a payment must be more than 0 and not more than what is open")
    invoice.payments.append(Payment(day, cents))
FIXTURE
mkdir -p "$(dirname 'billing/store.py')"
cat > 'billing/store.py' <<'FIXTURE'
import json
from datetime import date

from .invoice import Invoice, Payment


def save(path, invoices):
    rows = [
        {
            "number": invoice.number,
            "customer": invoice.customer,
            "total": invoice.total,
            "due": invoice.due.isoformat(),
            "payments": [{"day": p.day.isoformat(), "cents": p.cents} for p in invoice.payments],
        }
        for invoice in invoices
    ]
    with open(path, "w", encoding="utf-8") as file:
        json.dump(rows, file, indent=2)


def load(path):
    with open(path, encoding="utf-8") as file:
        rows = json.load(file)
    return [
        Invoice(
            row["number"],
            row["customer"],
            row["total"],
            date.fromisoformat(row["due"]),
            [Payment(date.fromisoformat(p["day"]), p["cents"]) for p in row["payments"]],
        )
        for row in rows
    ]
FIXTURE
mkdir -p "$(dirname 'tests/__init__.py')"
: > 'tests/__init__.py'
mkdir -p "$(dirname 'tests/test_dunning.py')"
cat > 'tests/test_dunning.py' <<'FIXTURE'
import unittest
from datetime import date

from billing.dunning import letters
from billing.invoice import add_payment, new_invoice


class DunningTest(unittest.TestCase):
    def test_a_late_invoice_gets_a_letter(self):
        invoice = new_invoice("R1", "Weber", 10000, date(2026, 8, 3))
        self.assertEqual(letters([invoice], date(2026, 8, 17)), [])
        self.assertEqual(
            letters([invoice], date(2026, 8, 18)),
            [{"invoice": "R1", "customer": "Weber", "cents": 10000}],
        )

    def test_a_paid_invoice_gets_no_letter(self):
        invoice = new_invoice("R1", "Weber", 10000, date(2026, 8, 3))
        add_payment(invoice, date(2026, 8, 10), 10000)
        self.assertEqual(letters([invoice], date(2026, 9, 30)), [])


if __name__ == "__main__":
    unittest.main()
FIXTURE
mkdir -p "$(dirname 'tests/test_invoice.py')"
cat > 'tests/test_invoice.py' <<'FIXTURE'
import tempfile
import unittest
from datetime import date
from pathlib import Path

from billing.invoice import add_payment, new_invoice
from billing.store import load, save


class InvoiceTest(unittest.TestCase):
    def test_due_day_is_a_working_day(self):
        self.assertEqual(new_invoice("R1", "Weber", 10000, date(2026, 8, 1)).due, date(2026, 8, 17))

    def test_a_payment_lowers_the_open_amount(self):
        invoice = new_invoice("R1", "Weber", 10000, date(2026, 8, 3))
        add_payment(invoice, date(2026, 8, 10), 2500)
        self.assertEqual(invoice.open, 7500)
        with self.assertRaises(ValueError):
            add_payment(invoice, date(2026, 8, 11), 7501)

    def test_save_and_load(self):
        invoice = new_invoice("R1", "Weber", 10000, date(2026, 8, 3))
        add_payment(invoice, date(2026, 8, 10), 2500)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "invoices.json"
            save(path, [invoice])
            self.assertEqual(load(path), [invoice])


if __name__ == "__main__":
    unittest.main()
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
