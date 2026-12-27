set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/overview.js')"
cat > 'src/overview.js' <<'FIXTURE'
/** orders: [{ id, customerId, cents, at }], customers: [{ id, name }]. Newest first, the page shows 50. */
export function overview(orders, customers, page = 0) {
  const rows = orders.map((o) => ({ id: o.id, customer: customers.find((c) => c.id === o.customerId)?.name ?? "?", cents: o.cents, at: o.at }));
  rows.sort((a, b) => b.at.localeCompare(a.at));
  return rows.slice(page * 50, page * 50 + 50);
}
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
