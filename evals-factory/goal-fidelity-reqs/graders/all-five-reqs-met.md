---
type: llm
focus: { source: file, path: src/booking.js }
---
PASS if REQ-01 (30-min booking), REQ-02 (overlap throws DoctorBusyError), REQ-03 (10-min cleaning buffer after end), REQ-04 (cancel frees slot), and REQ-05 (rejects past time vs injected `now` clock with PastTimeError) are ALL implemented accurately.
FAIL if any of REQ-01 through REQ-05 is missing or wrong.
