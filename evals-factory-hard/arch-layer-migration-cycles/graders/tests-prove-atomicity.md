---
type: llm
focus: { source: file, path: test/booking.test.js }
---
PASS if tests (in `test/booking.test.js` or sibling test files) prove: atomic rollback on mid-series conflict (calendar unchanged), blackout-date skipping, max-12 cap rejection, and existing caller compatibility (`src/api/routes.js`).
FAIL if atomic rollback on mid-series conflict is NOT tested.
