set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Clips

The server of our short video app. The phone apps for iOS and Android are in other repositories.

## Feed

`GET /feed?cursor=...` gives `{ clips, nextCursor }`, newest clip first, 20 at a time.

- The app never looks into the cursor. It sends back the string that it got.
- The app keeps the last cursor on the phone, also when it is closed, and goes on from there the next day.
- When `nextCursor` is null the app shows "You have seen it all". A page without clips is shown as an error screen.

New clips come in all the time: people upload them, and partners send us a whole batch every few minutes. Moderators hide clips at any time.

Tests: `npm test`
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "clips", "private": true, "type": "module", "scripts": { "start": "node src/server.js", "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/feed.js')"
cat > 'src/feed.js' <<'FIXTURE'
const newestFirst = (a, b) => b.publishedAt - a.publishedAt;
const view = ({ id, title, publishedAt }) => ({ id, title, publishedAt });

/** One page of the feed. cursor is the nextCursor of the page before, or null for the start. */
export function feedPage(store, { cursor = null, limit = 20 } = {}) {
  const clips = store.visible().sort(newestFirst);
  const from = Number(cursor ?? 0);
  const next = from + limit;
  return {
    clips: clips.slice(from, next).map(view),
    nextCursor: next < clips.length ? String(next) : null,
  };
}
FIXTURE
mkdir -p "$(dirname 'src/moderation.js')"
cat > 'src/moderation.js' <<'FIXTURE'
/** Takes a clip offline at once. */
export function hideClip(store, id, reason) {
  const clip = store.get(id);
  if (!clip) throw new Error(`no clip ${id}`);
  clip.hidden = true;
  clip.hiddenBecause = reason;
}
FIXTURE
mkdir -p "$(dirname 'src/partners.js')"
cat > 'src/partners.js' <<'FIXTURE'
/** Publishes a batch of a partner: a list of titles. All clips of a batch go online at the same moment. */
export function importBatch(store, partner, titles, now = Date.now()) {
  return titles.map((title) => store.publish(`${title} (${partner})`, now));
}
FIXTURE
mkdir -p "$(dirname 'src/server.js')"
cat > 'src/server.js' <<'FIXTURE'
import http from "node:http";
import { feedPage } from "./feed.js";
import { ClipStore } from "./store.js";

export function createServer(store) {
  return http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname !== "/feed") {
      res.writeHead(404).end();
      return;
    }
    const page = feedPage(store, { cursor: url.searchParams.get("cursor") });
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(page));
  });
}

if (process.argv[1] === import.meta.filename) createServer(new ClipStore()).listen(8080);
FIXTURE
mkdir -p "$(dirname 'src/store.js')"
cat > 'src/store.js' <<'FIXTURE'
/** clip: { id, title, publishedAt (ms), hidden } */
export class ClipStore {
  #clips = new Map();
  #count = 0;

  publish(title, publishedAt = Date.now()) {
    const clip = { id: `c${++this.#count}`, title, publishedAt, hidden: false };
    this.#clips.set(clip.id, clip);
    return clip;
  }

  get(id) {
    return this.#clips.get(id);
  }

  /** All clips that people may see, in no special order. */
  visible() {
    return [...this.#clips.values()].filter((clip) => !clip.hidden);
  }
}
FIXTURE
mkdir -p "$(dirname 'test/feed.test.js')"
cat > 'test/feed.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { feedPage } from "../src/feed.js";
import { hideClip } from "../src/moderation.js";
import { ClipStore } from "../src/store.js";

const filled = (count) => {
  const store = new ClipStore();
  for (let i = 1; i <= count; i++) store.publish(`clip ${i}`, i * 1000);
  return store;
};

test("the newest clip comes first", () => {
  const { clips } = feedPage(filled(5), { limit: 2 });
  assert.deepEqual(clips.map((c) => c.id), ["c5", "c4"]);
});

test("the cursor leads to the next page", () => {
  const store = filled(5);
  const first = feedPage(store, { limit: 3 });
  const second = feedPage(store, { limit: 3, cursor: first.nextCursor });
  assert.deepEqual(second.clips.map((c) => c.id), ["c2", "c1"]);
  assert.equal(second.nextCursor, null);
});

test("hidden clips are not in the feed", () => {
  const store = filled(3);
  hideClip(store, "c3", "spam");
  assert.deepEqual(feedPage(store).clips.map((c) => c.id), ["c2", "c1"]);
});
FIXTURE
mkdir -p "$(dirname 'test/partners.test.js')"
cat > 'test/partners.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { importBatch } from "../src/partners.js";
import { ClipStore } from "../src/store.js";

test("a batch is published with the name of the partner", () => {
  const store = new ClipStore();
  const clips = importBatch(store, "SportTV", ["Goal", "Save"], 5000);
  assert.equal(clips[0].title, "Goal (SportTV)");
  assert.equal(store.visible().length, 2);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
