set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Member area

The member area of our amateur theatre.

- `members/store.py` `load(path)` reads the accounts, `save(path, accounts)` writes them. `accounts` is a list of dicts
- `members/names.py` `clean_name(name)` user names do not depend on capital letters or spaces around them
- `members/auth.py` `sign_in(accounts, name, password)` returns the account or `None`
- `members/register.py` `register(accounts, name, password, email)` adds an account, raises `NameTaken`
- `members/passwords.py` hashes, `check(password, stored)` and `make(password)`
- `python3 -m members` lists the accounts in `data/accounts.json`

People choose their own user name when they register, most take their full name. Run the tests with
`python3 -m unittest`.
FIXTURE
mkdir -p "$(dirname 'data/accounts.json')"
cat > 'data/accounts.json' <<'FIXTURE'
[
  {
    "id": 3,
    "name": "margit olsen",
    "email": "margit@example.org",
    "password": "ba76992a60790743$89757d39bbbda50db7f54da6ab176143afd737d3983162d1452bdd5cd9ebf388"
  },
  {
    "id": 5,
    "name": "zo\u00eb brugni\u00e8re",
    "email": "zoe.b@example.org",
    "password": "cc4efc6ae0d270fd$9f141e46e19a584eb44fe07435812f2b1a68760965dda0682456d3201a771c93"
  },
  {
    "id": 8,
    "name": "tom baker",
    "email": "tom@example.org",
    "password": "132f322bdc46f8e3$aba76cc5260ba564e9e4174dd1defa02c5550aeda7bdadb609a25b615a53e0f6"
  },
  {
    "id": 12,
    "name": "ren\u00e9 dupont",
    "email": "rene.dupont@example.org",
    "password": "ed68b5515855537a$b0ade2ea45cf22612e7c0a004ec9751a38f9f17431a7cbbd3f5a7a153c8724c2"
  },
  {
    "id": 14,
    "name": "jo\u0308rg wei\u00df",
    "email": "jw@example.org",
    "password": "3ba34a197e698c88$f827b60e9f37a44b2883922a921b987ab714d4b52cfe08e4161857c970c49662"
  },
  {
    "id": 17,
    "name": "priya nair",
    "email": "priya@example.org",
    "password": "8f732f87457510d9$85edba9107a8aa8f04c8106adcf70080648434394bab3a70337c1156a55e6f31"
  },
  {
    "id": 19,
    "name": "rene\u0301 dupont",
    "email": "r.dupont.jr@example.org",
    "password": "18f8a64ee7f7b124$517673f6986c6cc72d3e620e71355011c8c382d4511d278d56b9baaa98864197"
  },
  {
    "id": 22,
    "name": "s\u00f8ren \u00f8. holm",
    "email": "soeren@example.org",
    "password": "6626e0d24e096d7a$c9ff8bb703ece99d8399988a02c14618d8ab7b84ac081bd5a85edff928950ee6"
  }
]
FIXTURE
mkdir -p "$(dirname 'members/__init__.py')"
cat > 'members/__init__.py' <<'FIXTURE'
"""The member area of the theatre."""
FIXTURE
mkdir -p "$(dirname 'members/__main__.py')"
cat > 'members/__main__.py' <<'FIXTURE'
from members.store import DATA, load

for account in load(DATA):
    print(f"{account['id']:>4}  {account['name']:<24} {account['email']}")
FIXTURE
mkdir -p "$(dirname 'members/auth.py')"
cat > 'members/auth.py' <<'FIXTURE'
from members.names import clean_name
from members.passwords import check


def sign_in(accounts, name, password):
    """The account with this name and password, or None."""
    wanted = clean_name(name)
    account = next((a for a in accounts if a["name"] == wanted), None)
    if account is None or not check(password, account["password"]):
        return None
    return account
FIXTURE
mkdir -p "$(dirname 'members/names.py')"
cat > 'members/names.py' <<'FIXTURE'
def clean_name(name):
    """User names do not depend on capital letters or spaces around them."""
    return name.strip().lower()
FIXTURE
mkdir -p "$(dirname 'members/passwords.py')"
cat > 'members/passwords.py' <<'FIXTURE'
import hashlib
import hmac
import os

ROUNDS = 2000


def _digest(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), ROUNDS).hex()


def make(password):
    """The text that we store for a password: "salt$hash"."""
    salt = os.urandom(8).hex()
    return f"{salt}${_digest(password, salt)}"


def check(password, stored):
    salt, digest = stored.split("$")
    return hmac.compare_digest(_digest(password, salt), digest)
FIXTURE
mkdir -p "$(dirname 'members/register.py')"
cat > 'members/register.py' <<'FIXTURE'
from members.names import clean_name
from members.passwords import make


class NameTaken(Exception):
    pass


def register(accounts, name, password, email):
    """Adds an account and returns it."""
    cleaned = clean_name(name)
    if any(a["name"] == cleaned for a in accounts):
        raise NameTaken(name)
    account = {
        "id": max((a["id"] for a in accounts), default=0) + 1,
        "name": cleaned,
        "email": email,
        "password": make(password),
    }
    accounts.append(account)
    return account
FIXTURE
mkdir -p "$(dirname 'members/store.py')"
cat > 'members/store.py' <<'FIXTURE'
import json
from pathlib import Path

DATA = Path(__file__).parent.parent / "data" / "accounts.json"


def load(path=DATA):
    """The accounts as a list of dicts: id, name, email, password (a hash)."""
    return json.loads(Path(path).read_text(encoding="utf-8"))


def save(path, accounts):
    Path(path).write_text(json.dumps(accounts, indent=2) + "\n", encoding="utf-8")
FIXTURE
mkdir -p "$(dirname 'tests/__init__.py')"
cat > 'tests/__init__.py' <<'FIXTURE'

FIXTURE
mkdir -p "$(dirname 'tests/test_sign_in.py')"
cat > 'tests/test_sign_in.py' <<'FIXTURE'
import unittest

from members.auth import sign_in
from members.register import NameTaken, register


class SignInTest(unittest.TestCase):
    def setUp(self):
        self.accounts = []
        register(self.accounts, "Tom Baker", "scarf-1974", "tom@example.org")

    def test_right_password(self):
        self.assertEqual(sign_in(self.accounts, " tom baker", "scarf-1974")["id"], 1)

    def test_wrong_password(self):
        self.assertIsNone(sign_in(self.accounts, "Tom Baker", "Scarf-1974"))

    def test_unknown_name(self):
        self.assertIsNone(sign_in(self.accounts, "Tom", "scarf-1974"))

    def test_name_is_taken(self):
        with self.assertRaises(NameTaken):
            register(self.accounts, "TOM BAKER", "other", "tom2@example.org")
FIXTURE
mkdir -p "$(dirname 'tests/test_store.py')"
cat > 'tests/test_store.py' <<'FIXTURE'
import tempfile
import unittest
from pathlib import Path

from members.store import load, save


class StoreTest(unittest.TestCase):
    def test_round_trip(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "accounts.json"
            save(path, [{"id": 1, "name": "zoë"}])
            self.assertEqual(load(path), [{"id": 1, "name": "zoë"}])
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
