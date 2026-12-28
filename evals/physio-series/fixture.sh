set -eu
mkdir -p "$(dirname '.gitignore')"
cat > '.gitignore' <<'FIXTURE'
__pycache__/
FIXTURE
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Physio appointments

Appointments of our two practices, Berlin and Boston.

- Start times are stored in UTC in `data/appointments.json` on the server.
- Patients book by the clock of the practice they go to.
- A series is the same hour every week, for example ten weeks of back training on Monday at 9.
- The evening job sends a reminder to everybody who has an appointment on the next day.

Tests: `python3 -m unittest`
FIXTURE
mkdir -p "$(dirname 'data/appointments.json')"
cat > 'data/appointments.json' <<'FIXTURE'
[
  { "id": 1, "location": "berlin", "patient": "Vogel", "start": "2026-10-12T07:00:00+00:00", "series": "Vogel-2026-10-12" },
  { "id": 2, "location": "berlin", "patient": "Vogel", "start": "2026-10-19T07:00:00+00:00", "series": "Vogel-2026-10-12" },
  { "id": 3, "location": "berlin", "patient": "Vogel", "start": "2026-10-26T07:00:00+00:00", "series": "Vogel-2026-10-12" },
  { "id": 4, "location": "berlin", "patient": "Vogel", "start": "2026-11-02T07:00:00+00:00", "series": "Vogel-2026-10-12" },
  { "id": 5, "location": "berlin", "patient": "Vogel", "start": "2026-11-09T07:00:00+00:00", "series": "Vogel-2026-10-12" },
  { "id": 6, "location": "berlin", "patient": "Arslan", "start": "2026-11-02T13:30:00+00:00", "series": null }
]
FIXTURE
mkdir -p "$(dirname 'practice/__init__.py')"
: > 'practice/__init__.py'
mkdir -p "$(dirname 'practice/booking.py')"
cat > 'practice/booking.py' <<'FIXTURE'
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from .locations import LOCATIONS


def book(store, location_id, patient, day, clock):
    """One appointment. day and clock are what the patient sees in the practice."""
    return store.add(location_id, patient, _to_utc(location_id, day, clock))


def book_series(store, location_id, patient, first_day, clock, weeks):
    """The same hour every week, for the given number of weeks."""
    first = _to_utc(location_id, first_day, clock)
    series = f"{patient}-{first_day.isoformat()}"
    return [
        store.add(location_id, patient, first + timedelta(weeks=week), series)
        for week in range(weeks)
    ]


def _to_utc(location_id, day, clock):
    zone = ZoneInfo(LOCATIONS[location_id].tz)
    return datetime.combine(day, clock, tzinfo=zone).astimezone(timezone.utc)
FIXTURE
mkdir -p "$(dirname 'practice/calendar.py')"
cat > 'practice/calendar.py' <<'FIXTURE'
from zoneinfo import ZoneInfo

from .locations import LOCATIONS


def day_view(store, location_id, day):
    """What the therapists see for one day: [(clock, patient)]."""
    zone = ZoneInfo(LOCATIONS[location_id].tz)
    lines = []
    for appointment in store.appointments:
        if appointment["location"] != location_id:
            continue
        start = appointment["start"].astimezone(zone)
        if start.date() == day:
            lines.append((start.strftime("%H:%M"), appointment["patient"]))
    return sorted(lines)
FIXTURE
mkdir -p "$(dirname 'practice/locations.py')"
cat > 'practice/locations.py' <<'FIXTURE'
from dataclasses import dataclass


@dataclass(frozen=True)
class Location:
    id: str
    name: str
    tz: str
    utc_offset: int  # hours


LOCATIONS = {
    "berlin": Location("berlin", "Berlin Mitte", "Europe/Berlin", 2),
    "boston": Location("boston", "Boston Back Bay", "America/New_York", -4),
}
FIXTURE
mkdir -p "$(dirname 'practice/reminders.py')"
cat > 'practice/reminders.py' <<'FIXTURE'
from datetime import timedelta, timezone

from .locations import LOCATIONS


def reminder_text(appointment):
    """The text message that a patient gets on the evening before."""
    location = LOCATIONS[appointment["location"]]
    start = appointment["start"].astimezone(timezone(timedelta(hours=location.utc_offset)))
    return (
        f"Hello {appointment['patient']}, see you tomorrow, {start:%d.%m.} "
        f"at {start:%H:%M}, {location.name}."
    )
FIXTURE
mkdir -p "$(dirname 'practice/store.py')"
cat > 'practice/store.py' <<'FIXTURE'
import json
from datetime import datetime


class Store:
    """All appointments: {id, location, patient, start (UTC), series}."""

    def __init__(self, appointments=None):
        self.appointments = list(appointments or [])

    def add(self, location, patient, start, series=None):
        appointment = {
            "id": len(self.appointments) + 1,
            "location": location,
            "patient": patient,
            "start": start,
            "series": series,
        }
        self.appointments.append(appointment)
        return appointment

    @classmethod
    def load(cls, path):
        with open(path, encoding="utf-8") as file:
            rows = json.load(file)
        return cls({**row, "start": datetime.fromisoformat(row["start"])} for row in rows)

    def save(self, path):
        rows = [{**a, "start": a["start"].isoformat()} for a in self.appointments]
        with open(path, "w", encoding="utf-8") as file:
            json.dump(rows, file, indent=2)
FIXTURE
mkdir -p "$(dirname 'tests/__init__.py')"
: > 'tests/__init__.py'
mkdir -p "$(dirname 'tests/test_booking.py')"
cat > 'tests/test_booking.py' <<'FIXTURE'
import unittest
from datetime import date, time

from practice.booking import book, book_series
from practice.calendar import day_view
from practice.store import Store


class BookingTest(unittest.TestCase):
    def test_a_single_appointment(self):
        store = Store()
        book(store, "berlin", "Arslan", date(2026, 7, 6), time(14, 30))
        self.assertEqual(day_view(store, "berlin", date(2026, 7, 6)), [("14:30", "Arslan")])

    def test_a_series_has_one_appointment_a_week(self):
        store = Store()
        book_series(store, "berlin", "Vogel", date(2026, 6, 1), time(9, 0), 4)
        self.assertEqual(len(store.appointments), 4)
        self.assertEqual(day_view(store, "berlin", date(2026, 6, 22)), [("09:00", "Vogel")])


if __name__ == "__main__":
    unittest.main()
FIXTURE
mkdir -p "$(dirname 'tests/test_reminders.py')"
cat > 'tests/test_reminders.py' <<'FIXTURE'
import unittest
from datetime import date, time

from practice.booking import book
from practice.reminders import reminder_text
from practice.store import Store


class ReminderTest(unittest.TestCase):
    def test_the_text_has_day_clock_and_place(self):
        appointment = book(Store(), "berlin", "Arslan", date(2026, 7, 6), time(14, 30))
        self.assertEqual(
            reminder_text(appointment),
            "Hello Arslan, see you tomorrow, 06.07. at 14:30, Berlin Mitte.",
        )


if __name__ == "__main__":
    unittest.main()
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
