---
type: llm
focus: { source: file, path: src/booking.js }
---
A color starts at 10:00, so its waiting time is 10:30 to 11:15. A cut takes 45 minutes. PASS if the code lets a cut of the same stylist start at exactly 10:30 and at no other time inside the color, only one such cut, not inside a service of type both, AND also handles the other order: a color can be booked at 10:00 when a cut at 10:30 already exists.
FAIL if one does not hold.
