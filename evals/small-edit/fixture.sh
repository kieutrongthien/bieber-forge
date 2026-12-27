set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'public/contact.html')"
cat > 'public/contact.html' <<'FIXTURE'
<form action="/contact" method="post">
  <label>Email <input name="email" type="email"></label>
  <button>Sumbit</button>
</form>
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
