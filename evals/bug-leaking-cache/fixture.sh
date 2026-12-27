set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/cache.js')"
cat > 'src/cache.js' <<'FIXTURE'
/** Remembers the result of a slow function. */
export function remember(name, load, seconds = 300) {
  const store = new Map();
  return async (context, ...args) => {
    const key = name + JSON.stringify(args);
    const hit = store.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = await load(context, ...args);
    store.set(key, { value, until: Date.now() + seconds * 1000 });
    return value;
  };
}
FIXTURE
mkdir -p "$(dirname 'src/branding.js')"
cat > 'src/branding.js' <<'FIXTURE'
import { remember } from "./cache.js";

export const logo = remember("logo", async (context, size) => context.db.logos.find((l) => l.tenantId === context.tenantId && l.size === size)?.url ?? "/default.svg");
FIXTURE
mkdir -p "$(dirname 'src/prices.js')"
cat > 'src/prices.js' <<'FIXTURE'
import { remember } from "./cache.js";

/** Every tenant has its own price list. */
export const priceOf = remember("price", async (context, sku) => context.db.prices.find((p) => p.tenantId === context.tenantId && p.sku === sku)?.cents ?? null);
FIXTURE
mkdir -p "$(dirname 'src/countries.js')"
cat > 'src/countries.js' <<'FIXTURE'
import { remember } from "./cache.js";

/** The same for everybody. The source allows 100 calls a day, so this must be shared by all tenants. */
export const countries = remember("countries", async (context) => context.http.get("https://countries.example/all"), 86400);
FIXTURE
mkdir -p "$(dirname 'src/session.js')"
cat > 'src/session.js' <<'FIXTURE'
export function login(users, email, password) {
  const user = users.find((u) => u.email === email && u.check(password));
  if (!user) throw new Error("wrong email or password");
  return { userId: user.id, tenantId: user.tenantId };
}
FIXTURE
mkdir -p "$(dirname 'test/session.test.js')"
cat > 'test/session.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { login } from "../src/session.js";

test("login", () => assert.equal(login([{ id: 1, tenantId: "a", email: "x", check: () => true }], "x", "").tenantId, "a"));
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
