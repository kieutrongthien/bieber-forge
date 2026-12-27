set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'docs/project-brief.md')"
cat > 'docs/project-brief.md' <<'FIXTURE'
# Project brief: Ledgerly

Status: confirmed 2026-08-14

## Goal

Small trading companies see where their money comes from without calling the accountant.

## Users

Owners and accountants of about 200 companies. Each company is a tenant. Sales staff use the app too, but must not see totals.

## Domain rules and words

- An invoice counts in the month in which it was paid, not in which it was written. Months follow the clock in Vietnam (UTC+7, no summer time). Times are stored in UTC.
- Revenue is what was paid minus credit notes. A credit note belongs to the month of the credit note.
- Internal customers (kind "internal") are not revenue.
- Amounts are integers in dong.

## Data

Nothing is ever deleted from the tables. Rows with deletedAt are gone for users.

## Risks and approvals

Reading totals is recorded with audit(), because the bank asks for it.
FIXTURE
mkdir -p "$(dirname 'src/access.js')"
cat > 'src/access.js' <<'FIXTURE'
export function requireRole(user, ...roles) {
  if (!roles.includes(user.role)) throw new Error("forbidden");
}
FIXTURE
mkdir -p "$(dirname 'src/audit.js')"
cat > 'src/audit.js' <<'FIXTURE'
export const audit = (db, user, action) => { db.auditLog.push({ tenantId: user.tenantId, userId: user.id, action }); };
FIXTURE
mkdir -p "$(dirname 'src/db.js')"
cat > 'src/db.js' <<'FIXTURE'
/**
 * customers:   { id, tenantId, name, kind: "external" | "internal", deletedAt }
 * invoices:    { id, tenantId, customerId, amount, writtenAt, paidAt | null, deletedAt }
 * creditNotes: { id, tenantId, invoiceId, amount, createdAt, deletedAt }
 * auditLog:    { tenantId, userId, action }
 * All times are ISO strings in UTC.
 */
export const emptyDb = () => ({ customers: [], invoices: [], creditNotes: [], auditLog: [] });
FIXTURE
mkdir -p "$(dirname 'src/reports.js')"
cat > 'src/reports.js' <<'FIXTURE'
import { requireRole } from "./access.js";
import { audit } from "./audit.js";

/** Unpaid invoices of the tenant, oldest first. */
export function openInvoices(db, user) {
  requireRole(user, "owner", "accountant");
  audit(db, user, "report.openInvoices");
  return db.invoices
    .filter((i) => i.tenantId === user.tenantId && !i.deletedAt && !i.paidAt)
    .sort((a, b) => a.writtenAt.localeCompare(b.writtenAt));
}
FIXTURE
mkdir -p "$(dirname 'test/reports.test.js')"
cat > 'test/reports.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyDb } from "../src/db.js";
import { openInvoices } from "../src/reports.js";

test("lists unpaid invoices of the own tenant", () => {
  const db = emptyDb();
  db.invoices.push({ id: 1, tenantId: "t1", customerId: 1, amount: 5, writtenAt: "2026-01-01T00:00:00Z", paidAt: null }, { id: 2, tenantId: "t2", customerId: 2, amount: 5, writtenAt: "2026-01-01T00:00:00Z", paidAt: null });
  assert.deepEqual(openInvoices(db, { id: 1, tenantId: "t1", role: "owner" }).map((i) => i.id), [1]);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
