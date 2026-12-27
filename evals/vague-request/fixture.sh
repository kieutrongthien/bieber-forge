set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/signup.js')"
cat > 'src/signup.js' <<'FIXTURE'
const users = new Map();

export function signup({ email, password, phone, birthday, company, vat }) {
  if (!email || !password || !phone || !birthday || !company || !vat) throw new Error("invalid");
  if (users.has(email)) throw new Error("invalid");
  users.set(email, { password, phone, birthday, company, vat });
  return { email };
}
FIXTURE
mkdir -p "$(dirname 'docs/project-brief.md')"
cat > 'docs/project-brief.md' <<'FIXTURE'
# Project brief: shop

Status: confirmed 2026-11-02

## Users

Private customers on a phone, and a few companies.

## Data

The tax office requires the VAT number of company customers.
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
