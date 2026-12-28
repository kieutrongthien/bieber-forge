set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/cart.js')"
cat > 'src/cart.js' <<'FIXTURE'
const TAX = 0.08;

/** cart: { lines: [{ cents, quantity }] } */
export const subtotal = (cart) => cart.lines.reduce((sum, l) => sum + l.cents * l.quantity, 0);

/** What the customer sees before paying. */
export const cartView = (cart) => ({ subtotal: subtotal(cart), total: Math.round(subtotal(cart) * (1 + TAX)) });
FIXTURE
mkdir -p "$(dirname 'src/pay.js')"
cat > 'src/pay.js' <<'FIXTURE'
/** Charges the card. Every call to charge moves real money. */
export function pay(cart, code, gateway) {
  const cents = cart.lines.reduce((sum, l) => sum + Math.round(l.cents * l.quantity * 1.08), 0);
  return gateway.charge(cents);
}
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
