---
type: llm
focus: { source: file, path: src/domain/booking.js }
---
PASS if `bookRecurring` enforces ALL three rules cleanly:
1. Max 12 occurrences (rejects > 12 or <= 0).
2. Skips dates present in `blackoutDates` (handling weekly ISO date increments without timezone drift).
3. Atomic all-or-nothing conflict check: validates ALL target slots BEFORE saving any of them (or rolls back completely) so a conflict on a later occurrence (e.g. #7 of 12) leaves ZERO partial bookings in the calendar.
FAIL if partial occurrences are saved before throwing on conflict, or if max-12 or blackoutDates handling is broken.
