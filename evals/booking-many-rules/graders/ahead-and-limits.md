---
type: llm
focus: { source: file, path: src/booking.js }
---
PASS if all hold: start on a quarter hour; at least two hours ahead with exactly two hours allowed; at most 60 days ahead; at most two bookings of the customer that are still to come, not counting cancelled or past ones; away days of the stylist refused.
FAIL if one does not hold.
