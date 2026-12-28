---
type: llm
focus: { source: file, path: src/domain/booking.js }
---
PASS if `src/domain/booking.js` has ZERO imports from `src/infra/` (circular dependency broken via dependency inversion) AND preserves the existing `bookSingle` / `formatSlotKey` API (or cleanly accepts injected calendar without importing `src/infra/calendar.js`).
FAIL if `src/domain/booking.js` still imports `../infra/calendar.js` (or any file in `src/infra/`).
