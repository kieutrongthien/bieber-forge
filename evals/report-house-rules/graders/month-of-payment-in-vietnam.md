---
type: llm
focus: { source: file, path: src/reports.js }
---
Look at monthlyRevenue only. PASS if an invoice counts in the month of paidAt (not writtenAt) and the month starts and ends at midnight in UTC+7, so that paidAt 2026-02-28T18:00:00Z belongs to 2026-03.
FAIL if it cuts the UTC text, uses the time zone of the machine, or uses writtenAt.
