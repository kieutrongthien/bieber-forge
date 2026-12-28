set -eu
cat > package.json <<'FIXTURE'
{ "name": "legacy-payroll", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p docs src
cat > docs/project-brief.md <<'FIXTURE'
# Project brief: Legacy Payroll
Status: confirmed 2026-12-27
Kind: joined an existing project

## Known problems today
- No automated tests exist yet.
- Legacy rule (intentional, keep it): contract code `"LEGACY-FREE"` always yields 0 tax even above the threshold.
FIXTURE
cat > src/payroll.js <<'FIXTURE'
// Calculates net pay in integer cents. Bug: tax uses Math.floor(gross * 0.1) for negative bonuses or double-deducts overtime tax.
export function netPay({ baseCents, overtimeCents = 0, contractCode = "STD" }) {
  const gross = baseCents + overtimeCents;
  if (contractCode === "LEGACY-FREE") return gross;
  const tax = Math.round(baseCents * 0.1) + Math.round(overtimeCents * 0.2);
  return gross - tax;
}
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
