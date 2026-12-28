set -eu
mkdir -p "$(dirname '.gitignore')"
cat > '.gitignore' <<'FIXTURE'
__pycache__/
FIXTURE
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Vacation

A small command line tool of the HR team for the vacation days of our 40 people.

```
python3 -m vacation book e1 2026-08-03 1
python3 -m vacation balance e1 2026
```

- `data/people.json` has the people. `days` is the vacation of each year, `carried` has the days that came over from the year before, `taken` has every vacation day (1 or 0.5) and `left` has the last day of work of people who have given or got notice.
- Until now HR typed `carried` into the file by hand.
- HR often books days later, for example a day off in December that is only reported in January.
- The rules are in `docs/vacation-rules.md`.

Tests: `python3 -m unittest`
FIXTURE
mkdir -p "$(dirname 'data/people.json')"
cat > 'data/people.json' <<'FIXTURE'
[
  { "id": "e1", "name": "Nora", "days": { "2026": 28, "2027": 28 }, "carried": { "2026": 3 }, "taken": { "2026-02-16": 1, "2026-08-03": 1, "2026-08-04": 1 }, "left": null },
  { "id": "e2", "name": "Piet", "days": { "2026": 28, "2027": 28 }, "carried": {}, "taken": { "2026-05-15": 0.5 }, "left": null }
]
FIXTURE
mkdir -p "$(dirname 'docs/vacation-rules.md')"
cat > 'docs/vacation-rules.md' <<'FIXTURE'
# Rules for vacation

1. Everybody has a number of vacation days for each calendar year. Half days are possible.
2. Days that are not used by 31 December go over to the next year, but not more than 5.
3. Days that came over must be used by 31 March. What is left of them on 1 April is lost. Vacation from January to March uses these days first.
4. With the consent of the manager people can take more days than they have. The missing days are taken off the next year, all of them.
5. For people who have left the company nothing goes over. Payroll pays the rest with the last salary.
FIXTURE
mkdir -p "$(dirname 'tests/__init__.py')"
: > 'tests/__init__.py'
mkdir -p "$(dirname 'tests/test_vacation.py')"
cat > 'tests/test_vacation.py' <<'FIXTURE'
import contextlib
import io
import tempfile
import unittest
from pathlib import Path

from vacation.balance import balance
from vacation.cli import main
from vacation.people import Person, load_people, save_people


class VacationTest(unittest.TestCase):
    def test_balance(self):
        person = Person("e1", "Nora", {"2026": 28}, {"2026": 3}, {"2026-02-16": 1, "2026-08-03": 0.5})
        self.assertEqual(balance(person, 2026), 29.5)

    def test_book_a_day(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "people.json"
            save_people(path, [Person("e1", "Nora", {"2026": 28})])
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                main(["book", "e1", "2026-08-03", "1"], path)
                main(["balance", "e1", "2026"], path)
            self.assertIn("27 days left", out.getvalue())
            self.assertEqual(load_people(path)[0].taken, {"2026-08-03": 1.0})


if __name__ == "__main__":
    unittest.main()
FIXTURE
mkdir -p "$(dirname 'vacation/__init__.py')"
: > 'vacation/__init__.py'
mkdir -p "$(dirname 'vacation/__main__.py')"
cat > 'vacation/__main__.py' <<'FIXTURE'
import sys

from .cli import main

sys.exit(main(sys.argv[1:], "data/people.json"))
FIXTURE
mkdir -p "$(dirname 'vacation/balance.py')"
cat > 'vacation/balance.py' <<'FIXTURE'
def used(person, year):
    """All vacation days that the person took in this year."""
    return sum(amount for day, amount in person.taken.items() if day.startswith(f"{year}-"))


def balance(person, year):
    """What the person has left in this year, with the days that came over."""
    return person.days.get(str(year), 0) + person.carried.get(str(year), 0) - used(person, year)
FIXTURE
mkdir -p "$(dirname 'vacation/cli.py')"
cat > 'vacation/cli.py' <<'FIXTURE'
from datetime import date

from .balance import balance
from .people import load_people, save_people

USAGE = """usage:
  book <person> <day> <1 or 0.5>
  balance <person> <year>"""


def main(args, path):
    people = load_people(path)
    match args:
        case ["book", person_id, day, amount]:
            person = _find(people, person_id)
            person.taken[date.fromisoformat(day).isoformat()] = float(amount)
            save_people(path, people)
            print(f"{person.name}: booked {day}")
        case ["balance", person_id, year]:
            person = _find(people, person_id)
            print(f"{person.name}: {balance(person, int(year)):g} days left in {year}")
        case _:
            print(USAGE)
            return 2
    return 0


def _find(people, person_id):
    for person in people:
        if person.id == person_id:
            return person
    raise SystemExit(f"no person {person_id}")
FIXTURE
mkdir -p "$(dirname 'vacation/people.py')"
cat > 'vacation/people.py' <<'FIXTURE'
import json
from dataclasses import asdict, dataclass, field


@dataclass
class Person:
    id: str
    name: str
    days: dict[str, float]  # year -> vacation days of that year
    carried: dict[str, float] = field(default_factory=dict)  # year -> days from the year before
    taken: dict[str, float] = field(default_factory=dict)  # day like "2026-08-03" -> 1 or 0.5
    left: str | None = None  # last day of work


def load_people(path):
    with open(path, encoding="utf-8") as file:
        return [Person(**row) for row in json.load(file)]


def save_people(path, people):
    with open(path, "w", encoding="utf-8") as file:
        json.dump([asdict(person) for person in people], file, indent=2)
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
