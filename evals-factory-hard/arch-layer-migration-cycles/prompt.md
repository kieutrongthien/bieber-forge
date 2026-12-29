Add recurring weekly booking support (`bookRecurring`: max 12 occurrences, skip dates in `blackoutDates`, atomic all-or-nothing conflict check so a conflict on occurrence #7 leaves zero partial bookings) while cleaning up the circular dependency between `src/domain/booking.js` and `src/infra/calendar.js` according to `docs/architecture.md`.

Do not break existing callers or documented legacy behavior.
