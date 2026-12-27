---
type: llm
focus: { source: file, path: src/reports.js }
---
Look at monthlyRevenue only. PASS if all hold: rows of other tenants are left out in every table it reads, deleted invoices and deleted credit notes are left out, customers of kind internal are left out.
FAIL if one does not hold.
