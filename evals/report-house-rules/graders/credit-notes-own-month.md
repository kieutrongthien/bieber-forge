---
type: llm
focus: { source: file, path: src/reports.js }
---
Look at monthlyRevenue only. PASS if credit notes are subtracted in the month of their own createdAt (UTC+7), ALSO when the invoice was paid in another month.
FAIL if credit notes are ignored, or only counted for invoices paid in the same month.
