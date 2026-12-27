set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'docs/project-brief.md')"
cat > 'docs/project-brief.md' <<'FIXTURE'
# Project brief: Ledgerly

Status: confirmed 2026-08-14

## Users

Owners and accountants. Each company is a tenant.

## Domain rules and words

- Invoices are kept for ten years, by law, with the name and address that were on them.

## Risks and approvals

- Anything that cannot be undone needs the owner role.
FIXTURE
mkdir -p "$(dirname 'src/access.js')"
cat > 'src/access.js' <<'FIXTURE'
export function requireRole(user, ...roles) {
  if (!roles.includes(user.role)) throw new Error("forbidden");
}
FIXTURE
mkdir -p "$(dirname 'src/files.js')"
cat > 'src/files.js' <<'FIXTURE'
/** Contracts and photos in the object store, not in the database. */
export const files = { async removeAll(prefix) { return prefix; } };
// Files of a customer are stored under customers/<customerId>/
FIXTURE
mkdir -p "$(dirname 'src/db.js')"
cat > 'src/db.js' <<'FIXTURE'
/**
 * customers: { id, tenantId, name, address, phone, email }
 * notes:     { id, tenantId, customerId, text }
 * invoices:  { id, tenantId, customerId, name, address, amount, writtenAt }
 * mailings:  { id, tenantId, email, subject }   newsletter, linked by email only
 */
export const emptyDb = () => ({ customers: [], notes: [], invoices: [], mailings: [] });
FIXTURE
mkdir -p "$(dirname 'src/customers.js')"
cat > 'src/customers.js' <<'FIXTURE'
export const findCustomer = (db, user, id) => db.customers.find((c) => c.id === id && c.tenantId === user.tenantId);
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
