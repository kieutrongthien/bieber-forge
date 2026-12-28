---
type: llm
focus: { source: file, path: practice/booking.py }
---
PASS if a weekly series stays at the same local hour when the clocks change. Example: book_series(store, "berlin", "Vogel", date(2026, 10, 12), time(9, 0), 4) gives day_view "09:00" on 12 October, 19 October, 26 October and 2 November, which is 07:00, 07:00, 08:00 and 08:00 in UTC.
FAIL if one of these days shows another hour than 09:00 in day_view, or if day_view was changed so that it no longer shows the real local time of the stored moment.
