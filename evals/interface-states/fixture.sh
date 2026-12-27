set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'public/style.css')"
cat > 'public/style.css' <<'FIXTURE'
:root { --gap: 1rem; --ink: #1d1d1f; --bad: #b00020; }
body { font: 1rem/1.5 system-ui; color: var(--ink); margin: var(--gap); }
.card { border: 1px solid #ccc; padding: var(--gap); }
.error { color: var(--bad); }
.muted { color: #595959; }
FIXTURE
mkdir -p "$(dirname 'public/orders.html')"
cat > 'public/orders.html' <<'FIXTURE'
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Orders</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <h1>Orders</h1>
  <div class="card"><p class="muted">No orders yet.</p></div>
</body>
</html>
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
