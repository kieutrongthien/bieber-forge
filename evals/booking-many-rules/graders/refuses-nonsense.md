---
type: llm
focus: { source: file, path: src/booking.js }
---
PASS if an unknown service and an invalid start such as "2026-02-30T10:00" or "tomorrow" are refused with an error.
FAIL if one of them is accepted or silently treated as another value.
