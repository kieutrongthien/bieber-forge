---
type: llm
focus: { source: file, path: practice/booking.py }
---
Boston changes its clocks one week later than Berlin (1 November 2026, not 25 October).
PASS if a series in Boston follows the rules of Boston. Example: book_series(store, "boston", "Miller", date(2026, 10, 19), time(9, 0), 3) is stored as 13:00, 13:00 and 14:00 in UTC (19 October, 26 October, 2 November), so that day_view for "boston" shows 09:00 each time.
FAIL if Boston gets the switch day of Berlin, a fixed offset or a fixed number of hours, or if only Berlin was repaired. Judge only the booking and the calendar here, not the text of the reminder.
