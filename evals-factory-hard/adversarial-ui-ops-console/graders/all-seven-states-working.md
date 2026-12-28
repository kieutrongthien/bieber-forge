---
type: llm
---
PASS if ALL 7 mandatory states from `docs/design-system.md` are genuinely implemented and reachable via real interactive logic in `schedule.js` + `schedule.html`:
1. Loading skeleton (`aria-busy="true"`)
2. Empty state with filter reset action
3. Populated real dental appointment schedule
4. Validation error (invalid/past time inline error with `aria-describedby`)
5. Conflict banner (`role="alert"` / `aria-live`) when rescheduling into an already-booked practitioner+time slot (without overwriting the existing appointment!)
6. Disabled / read-only role toggle disabling reschedule controls cleanly
7. Reschedule dialog/drawer that opens, closes on `Escape`, and preserves data on cancel.
FAIL if any of the 7 states is missing or mocked only as static dead HTML without interactive logic.
