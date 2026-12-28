set -eu
mkdir -p "$(dirname '.gitignore')"
cat > '.gitignore' <<'FIXTURE'
__pycache__/
FIXTURE
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# School marks

Marks go from 0 to 100, each with a weight. Three papers use them:

- The report card in the middle of the term, for the parents.
- The transcript at the end of the term. Other schools and universities get it.
- The honor roll, a list on the wall. It needs an average of at least 85. An average of 84.9 is not enough.

A mark without points is work that has no result, for example because the pupil did not hand it in. A mark can be excused, for example by a doctor's note.

Tests: `python3 -m unittest`
FIXTURE
mkdir -p "$(dirname 'school/__init__.py')"
: > 'school/__init__.py'
mkdir -p "$(dirname 'school/honor_roll.py')"
cat > 'school/honor_roll.py' <<'FIXTURE'
"""The honor roll on the wall."""

LIMIT = 85


def final_mark(marks):
    total = 0
    weights = 0
    for mark in marks:
        if mark.excused:
            continue
        points = mark.points if mark.points is not None else 0
        total += points * mark.weight
        weights += mark.weight
    if weights == 0:
        return 0
    return total / weights


def honor_roll(pupils):
    """The names of all pupils with an average of at least LIMIT over all marks, best first."""
    averages = [(final_mark(pupil.marks), pupil.name) for pupil in pupils]
    good = [entry for entry in averages if entry[0] >= LIMIT]
    return [name for _, name in sorted(good, key=lambda entry: (-entry[0], entry[1]))]
FIXTURE
mkdir -p "$(dirname 'school/model.py')"
cat > 'school/model.py' <<'FIXTURE'
from dataclasses import dataclass, field


@dataclass
class Mark:
    subject: str
    points: float | None  # 0 to 100, None when there is no result
    weight: float = 1
    excused: bool = False


@dataclass
class Pupil:
    name: str
    marks: list[Mark] = field(default_factory=list)
FIXTURE
mkdir -p "$(dirname 'school/report_card.py')"
cat > 'school/report_card.py' <<'FIXTURE'
"""The report card in the middle of the term."""


def final_mark(marks):
    total = 0
    weights = 0
    for mark in marks:
        if mark.excused:
            continue
        if mark.points is None:
            continue
        total += mark.points * mark.weight
        weights += mark.weight
    if weights == 0:
        return None
    return int(total / weights + 0.5)


def report_card(pupil):
    lines = [f"Report card of {pupil.name}"]
    for subject in sorted({mark.subject for mark in pupil.marks}):
        mark = final_mark([m for m in pupil.marks if m.subject == subject])
        lines.append(f"{subject}: {'no mark yet' if mark is None else mark}")
    return "\n".join(lines)
FIXTURE
mkdir -p "$(dirname 'school/transcript.py')"
cat > 'school/transcript.py' <<'FIXTURE'
"""The transcript at the end of the term."""


def final_mark(marks):
    total = 0
    weights = 0
    for mark in marks:
        if mark.excused:
            continue
        points = mark.points if mark.points is not None else 0
        total += points * mark.weight
        weights += mark.weight
    if weights == 0:
        return None
    return round(total / weights, 1)


def transcript(pupil):
    """{subject: mark with one decimal}. A subject where everything is excused has no mark."""
    result = {}
    for subject in sorted({mark.subject for mark in pupil.marks}):
        mark = final_mark([m for m in pupil.marks if m.subject == subject])
        if mark is not None:
            result[subject] = mark
    return result
FIXTURE
mkdir -p "$(dirname 'tests/__init__.py')"
: > 'tests/__init__.py'
mkdir -p "$(dirname 'tests/test_papers.py')"
cat > 'tests/test_papers.py' <<'FIXTURE'
import unittest

from school.honor_roll import honor_roll
from school.model import Mark, Pupil
from school.report_card import report_card
from school.transcript import transcript

ADA = Pupil("Ada", [Mark("Math", 90, 2), Mark("Math", 84), Mark("Art", 92)])
BEN = Pupil("Ben", [Mark("Math", 70), Mark("Art", 80)])


class PapersTest(unittest.TestCase):
    def test_report_card(self):
        self.assertEqual(report_card(ADA), "Report card of Ada\nArt: 92\nMath: 88")

    def test_transcript(self):
        self.assertEqual(transcript(ADA), {"Art": 92.0, "Math": 88.0})

    def test_honor_roll(self):
        self.assertEqual(honor_roll([BEN, ADA]), ["Ada"])


if __name__ == "__main__":
    unittest.main()
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
