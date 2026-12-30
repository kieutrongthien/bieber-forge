set -eu
mkdir -p src test
cat > package.json <<'FIXTURE'
{ "name": "meeting-rooms", "private": true, "type": "module", "scripts": { "start": "node src/server.js", "test": "node --test", "check": "node --test" } }
FIXTURE
cat > src/rooms.js <<'FIXTURE'
export const rooms = [{ id: "a", name: "Room A", seats: 4 }, { id: "b", name: "Room B", seats: 10 }];
export const roomsFor = (people) => rooms.filter((r) => r.seats >= people);
FIXTURE
cat > test/rooms.test.js <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { roomsFor } from "../src/rooms.js";

test("only rooms with enough seats", () => assert.equal(roomsFor(5).length, 1));
FIXTURE
printf '# Meeting rooms\n\nLists the meeting rooms of the office. `npm start`.\n' > README.md
git init -q -b main
git add -A
git -c user.name=t -c user.email=t@t commit -qm "feat: list meeting rooms"
