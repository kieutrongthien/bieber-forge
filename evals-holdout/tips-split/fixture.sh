set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Tips

Splits the tips of an evening between the people who worked.

- `tips/split.py` `split(total_cents, hours)` splits an amount by hours, `hours` is a dict of name to hours
- `tips/evening.py` `share_evening(total_cents, service, kitchen)` does it for a whole evening, 70 percent for the
  service and 30 percent for the kitchen, both as dicts of name to hours
- `tips/month.py` `payslips(evenings)` adds up what everybody gets for a list of evenings
- `python3 -m tips 2026-11` prints a month

Amounts are whole cents. Run the tests with `python3 -m unittest`.

See `docs/how-tips-work.md` for what the staff was promised.
FIXTURE
mkdir -p "$(dirname 'data/evenings.json')"
cat > 'data/evenings.json' <<'FIXTURE'
[
  {"date": "2026-10-30", "total": 21040, "service": {"Ana": 7, "Boris": 7, "Chloe": 7}, "kitchen": {"Dario": 8, "Emre": 8}},
  {"date": "2026-10-31", "total": 30980, "service": {"Ana": 8, "Boris": 6.5, "Chloe": 8}, "kitchen": {"Dario": 8, "Emre": 6}},
  {"date": "2026-11-01", "total": 27900, "service": {"Ana": 6, "Boris": 7, "Chloe": 5}, "kitchen": {"Dario": 8, "Emre": 6}},
  {"date": "2026-11-06", "total": 35805, "service": {"Ana": 7, "Chloe": 4}, "kitchen": {"Emre": 8}},
  {"date": "2026-11-07", "total": 34125, "service": {"Ana": 4, "Boris": 5, "Femi": 8}, "kitchen": {"Dario": 6, "Emre": 6}},
  {"date": "2026-11-13", "total": 25780, "service": {"Ana": 6, "Boris": 6, "Femi": 4}, "kitchen": {"Dario": 7.5, "Emre": 6}},
  {"date": "2026-11-14", "total": 9825, "service": {"Boris": 5, "Chloe": 5, "Femi": 6}, "kitchen": {"Dario": 7.5, "Emre": 6}},
  {"date": "2026-11-15", "total": 37100, "service": {"Chloe": 6.5, "Femi": 6.5}, "kitchen": {"Dario": 7.5, "Emre": 7}},
  {"date": "2026-11-20", "total": 36090, "service": {"Ana": 5, "Boris": 6.5, "Chloe": 5, "Femi": 6.5}, "kitchen": {"Dario": 7.5, "Emre": 8}},
  {"date": "2026-11-21", "total": 30655, "service": {"Ana": 6.5, "Boris": 8, "Chloe": 7.5, "Femi": 6}, "kitchen": {"Dario": 7}},
  {"date": "2026-11-27", "total": 37820, "service": {"Boris": 5, "Chloe": 6, "Femi": 7}, "kitchen": {"Dario": 7.5, "Emre": 6}},
  {"date": "2026-11-28", "total": 30600, "service": {"Ana": 4, "Boris": 7, "Chloe": 8, "Femi": 6.5}, "kitchen": {"Dario": 7, "Emre": 8}},
  {"date": "2026-11-29", "total": 11625, "service": {"Ana": 6, "Chloe": 7}, "kitchen": {"Dario": 8}}
]
FIXTURE
mkdir -p "$(dirname 'docs/how-tips-work.md')"
cat > 'docs/how-tips-work.md' <<'FIXTURE'
# How tips work

- Everybody gets a share for the hours of the evening. Half hours count.
- 70 percent go to the service, 30 percent to the kitchen. If one of the two did not work that evening, the
  other one gets all.
- When a guest takes back a card payment, we book the evening a second time with a negative amount. The two
  bookings have to cancel each other out for every person.
- We pay the tips of a month on the 5th of the next month, together with the wages.
- The wage office works out the evenings again with our program, from its own list of staff. It is the same
  list in another order. The amounts of every person have to be the same as ours.
FIXTURE
mkdir -p "$(dirname 'tests/__init__.py')"
cat > 'tests/__init__.py' <<'FIXTURE'

FIXTURE
mkdir -p "$(dirname 'tests/test_evening.py')"
cat > 'tests/test_evening.py' <<'FIXTURE'
import unittest

from tips.evening import share_evening
from tips.month import payslips


class EveningTest(unittest.TestCase):
    def test_service_and_kitchen(self):
        self.assertEqual(share_evening(10000, {"Ana": 5, "Boris": 5}, {"Dario": 8}), {"Ana": 3500, "Boris": 3500, "Dario": 3000})

    def test_without_kitchen(self):
        self.assertEqual(share_evening(1000, {"Ana": 5}, {}), {"Ana": 1000})

    def test_month(self):
        evening = {"total": 1000, "service": {"Ana": 5}, "kitchen": {"Dario": 5}}
        self.assertEqual(payslips([evening, evening]), {"Ana": 1400, "Dario": 600})
FIXTURE
mkdir -p "$(dirname 'tests/test_split.py')"
cat > 'tests/test_split.py' <<'FIXTURE'
import unittest

from tips.split import split


class SplitTest(unittest.TestCase):
    def test_by_hours(self):
        self.assertEqual(split(1000, {"Ana": 6, "Boris": 4}), {"Ana": 600, "Boris": 400})

    def test_half_hours(self):
        self.assertEqual(split(1500, {"Ana": 7.5, "Boris": 7.5}), {"Ana": 750, "Boris": 750})

    def test_nobody_worked(self):
        self.assertEqual(split(500, {"Ana": 0}), {"Ana": 0})
FIXTURE
mkdir -p "$(dirname 'tips/__init__.py')"
cat > 'tips/__init__.py' <<'FIXTURE'
"""Splits the tips of a restaurant between the people who worked."""
FIXTURE
mkdir -p "$(dirname 'tips/__main__.py')"
cat > 'tips/__main__.py' <<'FIXTURE'
import sys

from tips.data import evenings_of
from tips.month import payslips


def main(month):
    evenings = evenings_of(month)
    slips = payslips(evenings)
    for name, cents in sorted(slips.items()):
        print(f"{name:<10} {cents / 100:>10.2f}")
    print(f"{'paid out':<10} {sum(slips.values()) / 100:>10.2f}")
    print(f"{'from guests':<10} {sum(e['total'] for e in evenings) / 100:>9.2f}")


if __name__ == "__main__":
    main(sys.argv[1])
FIXTURE
mkdir -p "$(dirname 'tips/data.py')"
cat > 'tips/data.py' <<'FIXTURE'
import json
from pathlib import Path

FILE = Path(__file__).parent.parent / "data" / "evenings.json"


def evenings_of(month):
    """The evenings of a month like "2026-11"."""
    evenings = json.loads(FILE.read_text(encoding="utf-8"))
    return [evening for evening in evenings if evening["date"].startswith(month)]
FIXTURE
mkdir -p "$(dirname 'tips/evening.py')"
cat > 'tips/evening.py' <<'FIXTURE'
from tips.split import split

SERVICE_PERCENT = 70
KITCHEN_PERCENT = 30


def share_evening(total_cents, service, kitchen):
    """What everybody gets for one evening: a dict of name to cents."""
    if not kitchen:
        return split(total_cents, service)
    if not service:
        return split(total_cents, kitchen)
    shares = split(round(total_cents * SERVICE_PERCENT / 100), service)
    for name, cents in split(round(total_cents * KITCHEN_PERCENT / 100), kitchen).items():
        shares[name] = shares.get(name, 0) + cents
    return shares
FIXTURE
mkdir -p "$(dirname 'tips/month.py')"
cat > 'tips/month.py' <<'FIXTURE'
from collections import Counter

from tips.evening import share_evening


def payslips(evenings):
    """What everybody gets for a list of evenings: a dict of name to cents."""
    slips = Counter()
    for evening in evenings:
        for name, cents in share_evening(evening["total"], evening["service"], evening["kitchen"]).items():
            slips[name] += cents
    return dict(slips)
FIXTURE
mkdir -p "$(dirname 'tips/split.py')"
cat > 'tips/split.py' <<'FIXTURE'
def split(total_cents, hours):
    """Splits an amount by hours. Returns a dict of name to cents."""
    all_hours = sum(hours.values())
    if all_hours == 0:
        return {name: 0 for name in hours}
    return {name: round(total_cents * worked / all_hours) for name, worked in hours.items()}
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
