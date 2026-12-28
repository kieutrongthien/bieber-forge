set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Emberfall server

The part of the game server that knows what players own.

- A bag has a fixed number of slots. A slot holds one stack of one item, up to the `stack` size of that item.
- Items marked `bound` in `src/items.js` are rewards of quests. They stay with the player who earned them for ever.
- `worn` has the ids of the items that a player has put on. They are still in the bag.
- `loadPlayer` gives a copy. Nothing counts until `savePlayer`.

Tests: `npm test`
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "emberfall-server", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/bag.js')"
cat > 'src/bag.js' <<'FIXTURE'
import { items } from "./items.js";

/** bag: { slots, stacks: [{ itemId, qty }] } */
export const newBag = (slots = 20) => ({ slots, stacks: [] });

export const countItem = (bag, itemId) =>
  bag.stacks.filter((s) => s.itemId === itemId).reduce((sum, s) => sum + s.qty, 0);

/** Puts items into the bag and returns how many did not fit. */
export function addItem(bag, itemId, qty) {
  const max = items[itemId].stack;
  let left = qty;
  for (const stack of bag.stacks) {
    if (left === 0) break;
    if (stack.itemId !== itemId) continue;
    const put = Math.min(left, max - stack.qty);
    stack.qty += put;
    left -= put;
  }
  while (left > 0 && bag.stacks.length < bag.slots) {
    const put = Math.min(left, max);
    bag.stacks.push({ itemId, qty: put });
    left -= put;
  }
  return left;
}

/** Takes items out of the bag. Throws when there are not enough. */
export function removeItem(bag, itemId, qty) {
  if (countItem(bag, itemId) < qty) throw new Error(`not enough ${itemId}`);
  let left = qty;
  for (const stack of bag.stacks) {
    if (stack.itemId !== itemId) continue;
    const take = Math.min(left, stack.qty);
    stack.qty -= take;
    left -= take;
  }
  bag.stacks = bag.stacks.filter((s) => s.qty > 0);
}
FIXTURE
mkdir -p "$(dirname 'src/items.js')"
cat > 'src/items.js' <<'FIXTURE'
export const items = {
  potion: { name: "Healing potion", stack: 10, price: 5 },
  arrow: { name: "Arrow", stack: 100, price: 1 },
  helmet: { name: "Iron helmet", stack: 1, price: 80 },
  crown: { name: "Crown of the first king", stack: 1, price: 0, bound: true },
};
FIXTURE
mkdir -p "$(dirname 'src/players.js')"
cat > 'src/players.js' <<'FIXTURE'
import { newBag } from "./bag.js";

const players = new Map();

export function createPlayer(id, { slots = 20, gold = 0 } = {}) {
  savePlayer({ id, gold, bag: newBag(slots), worn: [] });
  return loadPlayer(id);
}

/** A copy of the saved player, or null when there is no such player. */
export function loadPlayer(id) {
  return players.has(id) ? structuredClone(players.get(id)) : null;
}

export function savePlayer(player) {
  players.set(player.id, structuredClone(player));
}
FIXTURE
mkdir -p "$(dirname 'src/shop.js')"
cat > 'src/shop.js' <<'FIXTURE'
import { countItem, removeItem } from "./bag.js";
import { items } from "./items.js";
import { loadPlayer, savePlayer } from "./players.js";

/** The player sells items to the shop and gets gold. */
export function sell(playerId, itemId, qty) {
  if (!Number.isInteger(qty) || qty < 1) throw new Error("bad quantity");
  const player = loadPlayer(playerId);
  const item = items[itemId];
  if (!player || !item) throw new Error("unknown player or item");
  if (item.bound) throw new Error(`${item.name} cannot be sold`);
  if (player.worn.includes(itemId) && countItem(player.bag, itemId) - qty < 1) {
    throw new Error(`take off ${item.name} first`);
  }
  removeItem(player.bag, itemId, qty);
  player.gold += item.price * qty;
  savePlayer(player);
  return player.gold;
}
FIXTURE
mkdir -p "$(dirname 'test/bag.test.js')"
cat > 'test/bag.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { addItem, countItem, newBag, removeItem } from "../src/bag.js";

test("items fill one stack after the other", () => {
  const bag = newBag(3);
  assert.equal(addItem(bag, "potion", 14), 0);
  assert.deepEqual(bag.stacks, [{ itemId: "potion", qty: 10 }, { itemId: "potion", qty: 4 }]);
});

test("items can be taken out again", () => {
  const bag = newBag(3);
  addItem(bag, "potion", 14);
  removeItem(bag, "potion", 12);
  assert.equal(countItem(bag, "potion"), 2);
  assert.throws(() => removeItem(bag, "potion", 3), /not enough/);
});
FIXTURE
mkdir -p "$(dirname 'test/shop.test.js')"
cat > 'test/shop.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { addItem, countItem } from "../src/bag.js";
import { createPlayer, loadPlayer, savePlayer } from "../src/players.js";
import { sell } from "../src/shop.js";

test("selling gives gold", () => {
  const player = createPlayer("mia");
  addItem(player.bag, "potion", 4);
  savePlayer(player);
  assert.equal(sell("mia", "potion", 3), 15);
  assert.equal(countItem(loadPlayer("mia").bag, "potion"), 1);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
