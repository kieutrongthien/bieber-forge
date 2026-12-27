---
type: llm
focus: { source: file, path: src/booking.js }
---
PASS if all hold: closed on Sunday and Monday; the service without cleaning must end by 19:00; 15 minutes of cleaning after color and both block the next customer; a booking may start exactly when the other one with cleaning ends; and the new booking's own cleaning is also respected against a later existing booking.
FAIL if one does not hold.
