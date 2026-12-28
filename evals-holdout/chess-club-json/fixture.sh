set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# chessclub

Pairings, results and ratings of our chess club.

- `chessclub/club.py` the data: `Club`, `Round` and `Game`
- `chessclub/play.py` `add_player(club, name)`, `start_round(club, day)`, `enter_result(club, white, black, result)`,
  `table(club)`
- `chessclub/storage.py` `load(path)` and `save(path, club)`, the file of our club is `storage.FILE`
- `chessclub/exchange.py` `export_games(club, path)`, `import_games(club, path)`
- `python3 -m chessclub` prints the table

```python
club = storage.load()
start_round(club, date(2026, 12, 4))
enter_result(club, 1, 2, "1-0")
storage.save(storage.FILE, club)
```

The program is started for each of these steps, so everything goes through the file. `docs/club-nights.md` tells how we
use it. Run the tests with `python3 -m unittest`.
FIXTURE
mkdir -p "$(dirname 'chessclub/__init__.py')"
cat > 'chessclub/__init__.py' <<'FIXTURE'
"""Pairings, results and ratings of a chess club."""
FIXTURE
mkdir -p "$(dirname 'chessclub/__main__.py')"
cat > 'chessclub/__main__.py' <<'FIXTURE'
from chessclub.play import table
from chessclub.storage import load

for place, (name, points, rating) in enumerate(table(load()), start=1):
    print(f"{place:>2}. {name:<16} {points:>4} {rating:>6}")
FIXTURE
mkdir -p "$(dirname 'chessclub/club.py')"
cat > 'chessclub/club.py' <<'FIXTURE'
from dataclasses import dataclass, field
from datetime import date


@dataclass
class Game:
    white: int
    black: int
    result: str | None = None  # "1-0", "0-1" or "1/2"


@dataclass
class Round:
    day: date
    games: list[Game] = field(default_factory=list)


@dataclass
class Club:
    players: dict[int, str] = field(default_factory=dict)  # number -> name
    ratings: dict[int, int] = field(default_factory=dict)  # number -> rating
    met: set[tuple[int, int]] = field(default_factory=set)  # pairs that have played, the lower number first
    rounds: list[Round] = field(default_factory=list)
    current: Round | None = None  # the round of rounds that is being played
    friendly: list[tuple[date, str, str, str]] = field(default_factory=list)  # day, white, black, result
FIXTURE
mkdir -p "$(dirname 'chessclub/exchange.py')"
cat > 'chessclub/exchange.py' <<'FIXTURE'
import pickle


def export_games(club, path):
    """Writes all games with a result to a file for another club."""
    games = [
        (round_.day, club.players[game.white], club.players[game.black], game.result)
        for round_ in club.rounds
        for game in round_.games
        if game.result
    ]
    with open(path, "wb") as file:
        pickle.dump(games, file)


def import_games(club, path):
    """Adds the games of another club to the friendly games. Returns how many were new."""
    with open(path, "rb") as file:
        games = pickle.load(file)
    new = [game for game in games if game not in club.friendly]
    club.friendly.extend(new)
    return len(new)
FIXTURE
mkdir -p "$(dirname 'chessclub/play.py')"
cat > 'chessclub/play.py' <<'FIXTURE'
from chessclub.club import Game, Round

START_RATING = 1200
POINTS = {"1-0": (1.0, 0.0), "0-1": (0.0, 1.0), "1/2": (0.5, 0.5)}


def _pair(a, b):
    return (min(a, b), max(a, b))


def add_player(club, name):
    number = max(club.players, default=0) + 1
    club.players[number] = name
    club.ratings[number] = START_RATING
    return number


def start_round(club, day):
    """Pairs the strongest players who have not met yet and returns the new round."""
    waiting = sorted(club.players, key=lambda n: (-club.ratings.get(n, START_RATING), n))
    club.current = Round(day)
    club.rounds.append(club.current)
    while len(waiting) > 1:
        first = waiting.pop(0)
        other = next((n for n in waiting if _pair(first, n) not in club.met), waiting[0])
        waiting.remove(other)
        club.met.add(_pair(first, other))
        club.current.games.append(Game(first, other))
    return club.current


def enter_result(club, white, black, result):
    """The result of a game in the round that is being played."""
    game = next(g for g in club.current.games if (g.white, g.black) == (white, black))
    game.result = result
    before = club.ratings.get(white, START_RATING), club.ratings.get(black, START_RATING)
    expected = 1 / (1 + 10 ** ((before[1] - before[0]) / 400))
    change = round(20 * (POINTS[result][0] - expected))
    club.ratings[white], club.ratings[black] = before[0] + change, before[1] - change


def table(club):
    """(name, points, rating) of all players, the best one first."""
    points = dict.fromkeys(club.players, 0.0)
    for round_ in club.rounds:
        for game in round_.games:
            if game.result:
                for number, won in zip((game.white, game.black), POINTS[game.result]):
                    points[number] += won
    rows = [(name, points[n], club.ratings.get(n, START_RATING)) for n, name in club.players.items()]
    return sorted(rows, key=lambda row: (-row[1], -row[2], row[0]))
FIXTURE
mkdir -p "$(dirname 'chessclub/storage.py')"
cat > 'chessclub/storage.py' <<'FIXTURE'
import pickle
from pathlib import Path

from chessclub.club import Club

FILE = Path(__file__).parent.parent / "data" / "club.pkl"


def load(path=None):
    """The club from the file. Without a file it is a new club."""
    path = Path(path or FILE)
    if not path.exists():
        return Club()
    with open(path, "rb") as file:
        return pickle.load(file)


def save(path, club):
    with open(path, "wb") as file:
        pickle.dump(club, file)
FIXTURE
mkdir -p "$(dirname 'docs/club-nights.md')"
cat > 'docs/club-nights.md' <<'FIXTURE'
# Club nights

- A round is started at the beginning of the evening. The results come in one after the other, some of them days later.
- Two players do not meet a second time as long as there is another opponent.
- The clubs in Linz and Graz use the same program. At the end of each month we send each other the file from
  `export_games` by mail and read it in, so that everybody has the friendly games too.
FIXTURE
mkdir -p "$(dirname 'tests/__init__.py')"
cat > 'tests/__init__.py' <<'FIXTURE'

FIXTURE
mkdir -p "$(dirname 'tests/test_club.py')"
cat > 'tests/test_club.py' <<'FIXTURE'
import tempfile
import unittest
from datetime import date
from pathlib import Path

from chessclub.club import Club
from chessclub.exchange import export_games, import_games
from chessclub.play import add_player, enter_result, start_round, table
from chessclub.storage import load, save


def small_club():
    club = Club()
    for name in ("Ada", "Ben", "Cleo", "Dan"):
        add_player(club, name)
    return club


class ClubTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder = Path(self.tmp.name)

    def test_a_round(self):
        club = small_club()
        games = start_round(club, date(2026, 12, 4)).games
        self.assertEqual([(g.white, g.black) for g in games], [(1, 2), (3, 4)])
        enter_result(club, 1, 2, "1-0")
        self.assertEqual(table(club)[0], ("Ada", 1.0, 1210))

    def test_storage(self):
        club = small_club()
        save(self.folder / "club", club)
        self.assertEqual(load(self.folder / "club"), club)
        self.assertEqual(load(self.folder / "other"), Club())

    def test_exchange(self):
        club, other = small_club(), Club()
        start_round(club, date(2026, 12, 4))
        enter_result(club, 1, 2, "1/2")
        export_games(club, self.folder / "games")
        self.assertEqual(import_games(other, self.folder / "games"), 1)
        self.assertEqual(import_games(other, self.folder / "games"), 0)
        self.assertEqual(other.friendly, [(date(2026, 12, 4), "Ada", "Ben", "1/2")])
FIXTURE
mkdir -p data
base64 -d > 'data/club.pkl' <<'FIXTURE'
gASVrgIAAAAAAACMDmNoZXNzY2x1Yi5jbHVilIwEQ2x1YpSTlCmBlH2UKIwHcGxheWVyc5R9lChL
AYwLUGlvdHIgWmVsa2+USwKMCk1hZ2RhIEhvcm6USwOMCUluZXMgUmFibJRLBIwKVG9iaWFzIFdl
eJRLBYwLU2VsbWEgQXlkaW6USwaMDEthcmwgUGljaGxlcpR1jAdyYXRpbmdzlH2UKEsBTaYESwJN
xARLA02wBEsETaYESwVNsARLBk2wBHWMA21ldJSPlChLAUsChpRLA0sEhpRLAUsFhpRLBEsGhpRL
AUsEhpRLAksDhpRLBUsGhpRLA0sGhpRLAksFhpSQjAZyb3VuZHOUXZQoaACMBVJvdW5klJOUKYGU
fZQojANkYXmUjAhkYXRldGltZZSMBGRhdGWUk5RDBAfqCwaUhZRSlIwFZ2FtZXOUXZQoaACMBEdh
bWWUk5QpgZR9lCiMBXdoaXRllEsBjAVibGFja5RLAowGcmVzdWx0lIwDMC0xlHViaCopgZR9lCho
LUsDaC5LBGgvjAMxLTCUdWJoKimBlH2UKGgtSwVoLksGaC+MAzEvMpR1YmV1YmgdKYGUfZQoaCBo
I0MEB+oLFJSFlFKUaCddlChoKimBlH2UKGgtSwJoLksDaC9oM3ViaCopgZR9lChoLUsFaC5LAWgv
aDZ1YmgqKYGUfZQoaC1LBmguSwRoL2g2dWJldWJoHSmBlH2UKGggaCNDBAfqDASUhZRSlGgnXZQo
aCopgZR9lChoLUsCaC5LBWgvTnViaCopgZR9lChoLUsDaC5LBmgvTnViaCopgZR9lChoLUsBaC5L
BGgvTnViZXViZYwHY3VycmVudJRoQ4wIZnJpZW5kbHmUXZQoaCNDBAfqChGUhZRSlGgIjAhKdXJl
IEtvc5RoM3SUYXViLg==
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
