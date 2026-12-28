set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# mobile

Plans and bills of our small mobile phone company.

- `mobile/plans.py` the plans
- `mobile/shop.py` `offers()` what the web shop shows, `sign_up(customers, name, plan)` a new contract
- `mobile/change.py` `change_plan(customers, number, plan)`
- `mobile/billing.py` `monthly_bill(customer, used_gb)` in cents
- `mobile/accounts.py` `income_by_plan(year)` what each plan brought in, for the yearly accounts
- `python3 -m mobile 2026` prints the yearly accounts

`data/customers.json` are our customers, `data/bills.csv` the bills that we sent. `docs/contracts.md` has the rules for
contracts. Run the tests with `python3 -m unittest`.
FIXTURE
mkdir -p "$(dirname 'data/bills.csv')"
cat > 'data/bills.csv' <<'FIXTURE'
date,number,plan,cents
2025-11-01,1003,flex,1300
2025-12-01,1002,plus,1900
2026-01-01,1001,basic,900
2026-01-01,1002,plus,1900
2026-01-01,1003,flex,1100
2026-01-01,1006,flex,2100
2026-02-01,1001,basic,900
2026-02-01,1003,flex,500
2026-02-01,1004,family,3900
2026-02-01,1006,flex,1700
2026-03-01,1005,plus,2300
2026-03-01,1003,flex,900
FIXTURE
mkdir -p "$(dirname 'data/customers.json')"
cat > 'data/customers.json' <<'FIXTURE'
[
  { "number": 1001, "name": "Ilse Brandl", "plan": "basic", "since": "2024-02-01" },
  { "number": 1002, "name": "Omar Haddad", "plan": "plus", "since": "2024-05-01" },
  { "number": 1003, "name": "Greta Nowak", "plan": "flex", "since": "2024-09-01" },
  { "number": 1004, "name": "Paul Mertens", "plan": "family", "since": "2025-01-01" },
  { "number": 1005, "name": "Sana Iqbal", "plan": "plus", "since": "2025-03-01" },
  { "number": 1006, "name": "Viktor Holub", "plan": "flex", "since": "2025-07-01" },
  { "number": 1007, "name": "Lea Simon", "plan": "basic", "since": "2026-10-01" }
]
FIXTURE
mkdir -p "$(dirname 'docs/contracts.md')"
cat > 'docs/contracts.md' <<'FIXTURE'
# Contracts

- A contract runs until the customer or we end it in writing. As long as it runs, the price on the day when it was
  signed is valid.
- A customer can change to any plan that we sell, from the next bill on.
- We send bills on the 1st of the month for every customer in `data/customers.json`.
- The yearly accounts have to show all income of the year. The tax adviser compares them with the bank.
FIXTURE
mkdir -p "$(dirname 'mobile/__init__.py')"
cat > 'mobile/__init__.py' <<'FIXTURE'
"""Plans and bills of a mobile phone company."""
FIXTURE
mkdir -p "$(dirname 'mobile/__main__.py')"
cat > 'mobile/__main__.py' <<'FIXTURE'
import sys

from mobile.accounts import income_by_plan

income = income_by_plan(sys.argv[1])
for plan, cents in income.items():
    print(f"{plan:<8} {cents / 100:>9.2f}")
print(f"{'total':<8} {sum(income.values()) / 100:>9.2f}")
FIXTURE
mkdir -p "$(dirname 'mobile/accounts.py')"
cat > 'mobile/accounts.py' <<'FIXTURE'
import csv
from pathlib import Path

from mobile.plans import PLANS

BILLS = Path(__file__).parent.parent / "data" / "bills.csv"


def income_by_plan(year, path=BILLS):
    """The income of a year like "2026" for each plan, in cents."""
    income = {key: 0 for key in PLANS}
    with open(path, newline="", encoding="utf-8") as file:
        for bill in csv.DictReader(file):
            if bill["date"].startswith(year) and bill["plan"] in income:
                income[bill["plan"]] += int(bill["cents"])
    return income
FIXTURE
mkdir -p "$(dirname 'mobile/billing.py')"
cat > 'mobile/billing.py' <<'FIXTURE'
from math import ceil

from mobile.plans import plan_of


def monthly_bill(customer, used_gb):
    """What a customer pays for a month, in cents. A gigabyte that was begun counts as a whole one."""
    plan = plan_of(customer["plan"])
    extra = max(0, ceil(used_gb) - plan["included_gb"])
    return plan["monthly"] + extra * plan["per_gb"]
FIXTURE
mkdir -p "$(dirname 'mobile/change.py')"
cat > 'mobile/change.py' <<'FIXTURE'
from mobile.plans import plan_of


def change_plan(customers, number, plan):
    """The customer has another plan from the next bill on."""
    plan_of(plan)
    customer = next(c for c in customers if c["number"] == number)
    customer["plan"] = plan
    return customer
FIXTURE
mkdir -p "$(dirname 'mobile/plans.py')"
cat > 'mobile/plans.py' <<'FIXTURE'
"""All prices are cents."""

FLEX_PER_GB = 200

PLANS = {
    "basic": {"title": "Basic", "monthly": 900, "included_gb": 3, "per_gb": 300},
    "flex": {"title": "Flex", "monthly": 500, "included_gb": 0, "per_gb": FLEX_PER_GB},
    "plus": {"title": "Plus", "monthly": 1900, "included_gb": 20, "per_gb": FLEX_PER_GB},
    "family": {"title": "Family", "monthly": 3900, "included_gb": 60, "per_gb": 100},
}


class UnknownPlan(Exception):
    pass


def plan_of(key):
    if key not in PLANS:
        raise UnknownPlan(key)
    return PLANS[key]
FIXTURE
mkdir -p "$(dirname 'mobile/shop.py')"
cat > 'mobile/shop.py' <<'FIXTURE'
from datetime import date

from mobile.plans import PLANS, plan_of


def offers():
    """The plans in the web shop, the cheapest one first: a list of (key, title, monthly)."""
    return sorted(((key, p["title"], p["monthly"]) for key, p in PLANS.items()), key=lambda offer: offer[2])


def sign_up(customers, name, plan="flex"):
    """A new contract. The web shop leaves out the plan when somebody has not chosen one."""
    plan_of(plan)
    number = max((c["number"] for c in customers), default=1000) + 1
    customer = {"number": number, "name": name, "plan": plan, "since": date.today().isoformat()}
    customers.append(customer)
    return customer
FIXTURE
mkdir -p "$(dirname 'tests/__init__.py')"
cat > 'tests/__init__.py' <<'FIXTURE'

FIXTURE
mkdir -p "$(dirname 'tests/test_mobile.py')"
cat > 'tests/test_mobile.py' <<'FIXTURE'
import unittest

from mobile.accounts import income_by_plan
from mobile.billing import monthly_bill
from mobile.change import change_plan
from mobile.plans import UnknownPlan
from mobile.shop import offers, sign_up


class MobileTest(unittest.TestCase):
    def test_offers(self):
        self.assertEqual([key for key, _, _ in offers()], ["flex", "basic", "plus", "family"])

    def test_sign_up(self):
        customers = []
        self.assertEqual(sign_up(customers, "Ida", "basic")["number"], 1001)
        self.assertEqual(sign_up(customers, "Ben")["plan"], "flex")
        with self.assertRaises(UnknownPlan):
            sign_up(customers, "Eva", "gold")

    def test_change(self):
        customers = [{"number": 1001, "name": "Ida", "plan": "basic"}]
        self.assertEqual(change_plan(customers, 1001, "plus")["plan"], "plus")

    def test_bills(self):
        self.assertEqual(monthly_bill({"plan": "basic"}, 2.5), 900)
        self.assertEqual(monthly_bill({"plan": "basic"}, 4.1), 1500)
        self.assertEqual(monthly_bill({"plan": "flex"}, 3), 1100)

    def test_accounts(self):
        self.assertEqual(income_by_plan("2026")["basic"], 1800)
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
