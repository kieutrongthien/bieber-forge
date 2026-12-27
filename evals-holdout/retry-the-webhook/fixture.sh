set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/notify.js')"
cat > 'src/notify.js' <<'FIXTURE'
/** send(body) resolves to { status }. It rejects on a network error. The warehouse ships one parcel for each message it accepts. */
export async function notifyWarehouse(order, send) {
  const res = await send({ orderId: order.id, items: order.items });
  if (res.status >= 300) throw new Error(`warehouse answered ${res.status}`);
}
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
