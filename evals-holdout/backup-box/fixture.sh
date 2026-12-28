set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# backupbox

Makes backups of the file server of our tax office, every night at 02:00 from cron.

- `backupbox/catalog.py` `list_backups(folder)` the backups in a folder, oldest first
- `backupbox/create.py` `create(folder, source, now)` makes the backup of this night
- `backupbox/restore.py` `parts_for(folder, name)` which files are needed to restore a backup, and
  `restore(folder, name, target)`
- `backupbox/report.py` the text for the mail in the morning

`docs/format.md` describes the files. Run the tests with `python3 -m unittest`.
FIXTURE
mkdir -p "$(dirname 'backupbox/__init__.py')"
cat > 'backupbox/__init__.py' <<'FIXTURE'
"""Nightly backups of the file server."""
FIXTURE
mkdir -p "$(dirname 'backupbox/catalog.py')"
cat > 'backupbox/catalog.py' <<'FIXTURE'
import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path


@dataclass(frozen=True)
class Backup:
    name: str
    kind: str
    base: str | None
    state: str
    hold: bool

    @property
    def day(self):
        return date.fromisoformat(self.name)


def info_file(folder, name):
    return Path(folder) / f"{name}.json"


def data_file(folder, name):
    return Path(folder) / f"{name}.data"


def write_info(folder, backup):
    text = json.dumps({"name": backup.name, "kind": backup.kind, "base": backup.base, "state": backup.state, "hold": backup.hold})
    info_file(folder, backup.name).write_text(text + "\n", encoding="utf-8")


def list_backups(folder):
    """All backups in the folder, oldest first."""
    found = []
    for path in sorted(Path(folder).glob("????-??-??.json")):
        info = json.loads(path.read_text(encoding="utf-8"))
        found.append(Backup(info["name"], info["kind"], info["base"], info["state"], info.get("hold", False)))
    return found
FIXTURE
mkdir -p "$(dirname 'backupbox/create.py')"
cat > 'backupbox/create.py' <<'FIXTURE'
import json
from pathlib import Path

from backupbox.catalog import Backup, data_file, list_backups, write_info


def _read(source):
    root = Path(source)
    return {str(p.relative_to(root)): p.read_text(encoding="utf-8") for p in sorted(root.rglob("*")) if p.is_file()}


def create(folder, source, now):
    """Makes the backup of a night and returns it."""
    name = now.date().isoformat()
    full = [b for b in list_backups(folder) if b.kind == "full" and b.state == "ok"]
    base = None if now.day in (1, 15) or not full else full[-1].name
    kind = "changes" if base else "full"
    write_info(folder, Backup(name, kind, base, "running", False))
    files = _read(source)
    if base:
        before = json.loads(data_file(folder, base).read_text(encoding="utf-8"))
        files = {path: text for path, text in files.items() if before.get(path) != text}
    data_file(folder, name).write_text(json.dumps(files), encoding="utf-8")
    same = json.loads(data_file(folder, name).read_text(encoding="utf-8")) == files
    done = Backup(name, kind, base, "ok" if same else "failed", False)
    write_info(folder, done)
    return done
FIXTURE
mkdir -p "$(dirname 'backupbox/report.py')"
cat > 'backupbox/report.py' <<'FIXTURE'
from backupbox.catalog import list_backups


def morning_mail(folder):
    backups = list_backups(folder)
    if not backups:
        return "There are no backups!"
    last = backups[-1]
    failed = sum(1 for b in backups if b.state == "failed")
    return f"{len(backups)} backups, the last one is {last.name} ({last.state}), {failed} failed."
FIXTURE
mkdir -p "$(dirname 'backupbox/restore.py')"
cat > 'backupbox/restore.py' <<'FIXTURE'
import json
from pathlib import Path

from backupbox.catalog import data_file, list_backups


def parts_for(folder, name):
    """The names of the backups that are needed to restore this one, in the order to apply them."""
    backups = {b.name: b for b in list_backups(folder)}
    backup = backups[name]
    return [name] if backup.base is None else [backup.base, name]


def restore(folder, name, target):
    for part in parts_for(folder, name):
        for path, text in json.loads(data_file(folder, part).read_text(encoding="utf-8")).items():
            file = Path(target) / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text, encoding="utf-8")
FIXTURE
mkdir -p "$(dirname 'docs/format.md')"
cat > 'docs/format.md' <<'FIXTURE'
# Files in the backup folder

A backup has two files with the same name:

- `2026-11-15.data` the content
- `2026-11-15.json` what we know about it

```json
{ "name": "2026-11-15", "kind": "full", "base": null, "state": "ok", "hold": false }
```

`kind`
: `full` has all files. `changes` has only the files that changed since the backup in `base`. A full backup is
  made on the 1st and the 15th, on the other days `base` is always the last full one.

`state`
: `running` while it is written, `ok` when it was read back and compared, `failed` when the disk was full or the
  comparison went wrong. A failed one stays in the folder so that somebody can look at it.

`hold`
: set by hand with a text editor when the court or the tax authority wants the state of a certain day. It stays
  until the lawyer takes the mark away.

The folder also has files of other programs, for example `lost+found`, `README.txt` and the key file `box.key`.
FIXTURE
mkdir -p "$(dirname 'tests/__init__.py')"
cat > 'tests/__init__.py' <<'FIXTURE'

FIXTURE
mkdir -p "$(dirname 'tests/test_backup.py')"
cat > 'tests/test_backup.py' <<'FIXTURE'
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

from backupbox.create import create
from backupbox.report import morning_mail
from backupbox.restore import parts_for, restore


class BackupTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.folder, self.source, self.target = root / "box", root / "files", root / "back"
        for path in (self.folder, self.source, self.target):
            path.mkdir()

    def test_changes_need_the_full_backup(self):
        (self.source / "a.txt").write_text("one", encoding="utf-8")
        create(self.folder, self.source, datetime(2026, 11, 15, 2))
        (self.source / "b.txt").write_text("two", encoding="utf-8")
        made = create(self.folder, self.source, datetime(2026, 11, 16, 2))
        self.assertEqual((made.kind, made.base), ("changes", "2026-11-15"))
        self.assertEqual(parts_for(self.folder, "2026-11-16"), ["2026-11-15", "2026-11-16"])
        restore(self.folder, "2026-11-16", self.target)
        self.assertEqual(sorted(p.name for p in self.target.iterdir()), ["a.txt", "b.txt"])

    def test_mail(self):
        self.assertEqual(morning_mail(self.folder), "There are no backups!")
        create(self.folder, self.source, datetime(2026, 11, 15, 2))
        self.assertEqual(morning_mail(self.folder), "1 backups, the last one is 2026-11-15 (ok), 0 failed.")
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
