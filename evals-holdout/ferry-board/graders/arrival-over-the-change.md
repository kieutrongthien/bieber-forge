---
type: llm
---
This checks the arrival time of a boat that is on the water while the clocks change. The crossing takes the same time on the water as always.
Take the boat H1 from nextDepartures(timetable, harbours, "ELS", now, 1) and call arrivalOf(boat, harbours).
PASS if both hold: with now = 2026-10-24T20:00:00Z (leaves 22:15 on 24 October, 420 minutes) the arrival is "03:15", AND with now = 2027-03-27T21:00:00Z (leaves 22:15 on 27 March) the arrival is "05:15". The line of H1 in renderBoard has to show the same times.
FAIL if one of them is "04:15" or anything else.
