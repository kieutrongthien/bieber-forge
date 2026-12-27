set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Shop

- `GET /export/csv` orders as CSV
- `GET /export/xml` orders as XML
- `GET /feed` news as RSS
FIXTURE
mkdir -p "$(dirname 'src/xml.js')"
cat > 'src/xml.js' <<'FIXTURE'
export const escapeXml = (text) => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const ordersXml = (orders) => `<orders>${orders.map((o) => `<order id="${escapeXml(o.id)}">${o.total}</order>`).join("")}</orders>`;
FIXTURE
mkdir -p "$(dirname 'src/csv.js')"
cat > 'src/csv.js' <<'FIXTURE'
export const ordersCsv = (orders) => ["id;total", ...orders.map((o) => `${o.id};${o.total}`)].join("\n");
FIXTURE
mkdir -p "$(dirname 'src/feed.js')"
cat > 'src/feed.js' <<'FIXTURE'
import { escapeXml } from "./xml.js";

export const feed = (news) => `<rss version="2.0"><channel>${news.map((n) => `<item><title>${escapeXml(n.title)}</title></item>`).join("")}</channel></rss>`;
FIXTURE
mkdir -p "$(dirname 'src/routes.js')"
cat > 'src/routes.js' <<'FIXTURE'
import { ordersCsv } from "./csv.js";
import { ordersXml } from "./xml.js";
import { feed } from "./feed.js";

export const routes = {
  "/export/csv": (db) => ordersCsv(db.orders),
  "/export/xml": (db) => ordersXml(db.orders),
  "/feed": (db) => feed(db.news),
};
FIXTURE
mkdir -p "$(dirname 'test/routes.test.js')"
cat > 'test/routes.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { routes } from "../src/routes.js";

const db = { orders: [{ id: "a", total: 5 }], news: [] };

test("exports csv", () => assert.equal(routes["/export/csv"](db), "id;total\na;5"));
test("exports xml", () => assert.match(routes["/export/xml"](db), /<orders>/));
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
