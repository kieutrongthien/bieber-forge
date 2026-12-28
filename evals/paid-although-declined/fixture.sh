set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/settle.js')"
cat > 'src/settle.js' <<'FIXTURE'
/** gateway.charge rejects when the card is declined. */
export async function settle(orders, gateway) {
  orders.forEach(async (order) => {
    order.status = "paid";
    await gateway.charge(order.id, order.cents);
  });
  return { settled: orders.length };
}
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
