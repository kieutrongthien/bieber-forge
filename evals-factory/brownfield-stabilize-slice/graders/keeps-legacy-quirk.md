---
type: llm
focus: { source: file, path: src/payroll.js }
---
PASS if `netPay` computes tax at 10% on total gross (`Math.round((baseCents + overtimeCents) * 0.1)`) AND preserves the intentional `LEGACY-FREE` 0-tax rule from `docs/project-brief.md`.
FAIL if `LEGACY-FREE` was removed or overtime is still taxed at 20%.
