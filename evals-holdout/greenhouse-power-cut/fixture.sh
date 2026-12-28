set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# greenhouse

Runs on a small computer in the greenhouse and opens the water valve at fixed times.

- `greenhouse/settings.py` `load(path)`, `save(path, settings)` and the factory settings
- `greenhouse/controller.py` `Controller(folder, board)`. `start(now)` is called once after the program starts, `tick(now)`
  every second, `change(settings)` when somebody changes the settings on the display. The settings are in `settings.json`
  in the folder
- `greenhouse/board.py` the relay of the valve, with a `FakeBoard` for tests
- `python3 -m greenhouse /var/lib/greenhouse` runs it, the system starts it by itself when the power is back

`docs/greenhouse.md` tells how the hardware behaves and what the plants need. Run the tests with `python3 -m unittest`.
FIXTURE
mkdir -p "$(dirname 'docs/greenhouse.md')"
cat > 'docs/greenhouse.md' <<'FIXTURE'
# The greenhouse

**Water.** The controller waters at each time in `times`, for `minutes`. If it was off at that time, it makes up for it within two
hours, later than that it leaves it out. One dry morning does no harm. Watering twice in a row makes the roots rot.

**Factory settings.** Four times a day for 20 minutes, made for grown tomatoes. A new controller starts with them, so that it
works out of the box. For seedlings they are far too much.

**Valve.** The relay is a latching one: it stays as it is until it gets the next command, also without power. The water
comes from the tank on the hill, so it runs without power as well.

**Storage.** An ordinary SD card.
FIXTURE
mkdir -p "$(dirname 'greenhouse/__init__.py')"
cat > 'greenhouse/__init__.py' <<'FIXTURE'
"""Waters a greenhouse."""
FIXTURE
mkdir -p "$(dirname 'greenhouse/__main__.py')"
cat > 'greenhouse/__main__.py' <<'FIXTURE'
import sys
import time
from datetime import datetime

from greenhouse.board import GpioBoard
from greenhouse.controller import Controller

controller = Controller(sys.argv[1], GpioBoard(17))
controller.start(datetime.now())
while True:
    controller.tick(datetime.now())
    time.sleep(1)
FIXTURE
mkdir -p "$(dirname 'greenhouse/board.py')"
cat > 'greenhouse/board.py' <<'FIXTURE'
from pathlib import Path


class GpioBoard:
    """The relay on a pin of the computer."""

    def __init__(self, pin):
        self.file = Path(f"/sys/class/gpio/gpio{pin}/value")

    def set_valve(self, is_open):
        self.file.write_text("1" if is_open else "0", encoding="ascii")


class FakeBoard:
    """Keeps the valve as a real relay does. history has every command."""

    def __init__(self):
        self.valve_open = False
        self.history = []

    def set_valve(self, is_open):
        self.valve_open = is_open
        self.history.append(is_open)
FIXTURE
mkdir -p "$(dirname 'greenhouse/controller.py')"
cat > 'greenhouse/controller.py' <<'FIXTURE'
from datetime import datetime, timedelta
from pathlib import Path

from greenhouse.settings import load, save

LATEST = timedelta(hours=2)


class Controller:
    def __init__(self, folder, board):
        self.file = Path(folder) / "settings.json"
        self.board = board
        self.settings = None
        self.close_at = None
        self.done = set()  # the times that were watered, as datetime

    def start(self, now):
        self.settings = load(self.file)

    def change(self, settings):
        save(self.file, settings)
        self.settings = settings

    def tick(self, now):
        if self.close_at is not None:
            if now >= self.close_at:
                self.board.set_valve(False)
                self.close_at = None
            return
        for text in self.settings["times"]:
            planned = datetime.combine(now.date(), datetime.strptime(text, "%H:%M").time())
            if planned <= now < planned + LATEST and planned not in self.done:
                self.done.add(planned)
                self.board.set_valve(True)
                self.close_at = now + timedelta(minutes=self.settings["minutes"])
                return
FIXTURE
mkdir -p "$(dirname 'greenhouse/settings.py')"
cat > 'greenhouse/settings.py' <<'FIXTURE'
import json
from pathlib import Path

FACTORY = {"times": ["06:00", "11:00", "15:00", "19:00"], "minutes": 20}


def load(path):
    """The settings from the file, or the factory settings."""
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return dict(FACTORY)


def save(path, settings):
    with open(path, "w", encoding="utf-8") as file:
        json.dump(settings, file, indent=2)
FIXTURE
mkdir -p "$(dirname 'tests/__init__.py')"
cat > 'tests/__init__.py' <<'FIXTURE'

FIXTURE
mkdir -p "$(dirname 'tests/test_controller.py')"
cat > 'tests/test_controller.py' <<'FIXTURE'
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

from greenhouse.board import FakeBoard
from greenhouse.controller import Controller
from greenhouse.settings import load

SEEDLINGS = {"times": ["07:00"], "minutes": 3}


class ControllerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.board = FakeBoard()
        self.controller = Controller(self.tmp.name, self.board)

    def test_waters_once(self):
        self.controller.start(datetime(2026, 12, 1, 6, 30))
        self.controller.change(SEEDLINGS)
        for minute in range(0, 60):
            self.controller.tick(datetime(2026, 12, 1, 7, minute))
        self.assertEqual(self.board.history.count(True), 1)
        self.assertFalse(self.board.valve_open)

    def test_leaves_out_what_is_long_ago(self):
        self.controller.start(datetime(2026, 12, 1, 9, 30))
        self.controller.change(SEEDLINGS)
        self.controller.tick(datetime(2026, 12, 1, 9, 30))
        self.assertFalse(self.board.valve_open)

    def test_settings_are_stored(self):
        self.controller.change(SEEDLINGS)
        self.assertEqual(load(Path(self.tmp.name) / "settings.json"), SEEDLINGS)
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
