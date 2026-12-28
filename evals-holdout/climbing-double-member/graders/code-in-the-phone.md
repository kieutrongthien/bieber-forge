---
type: llm
---
This checks the QR code of the member id that was dropped. docs/desk.md says that the app keeps it for good.
Load data/sample.json as db and call mergeMembers(db, "m-1", "m-2").
PASS if checkIn(db, "m-2", new Date("2026-12-01T10:00:00Z")) returns ok: true with the member m-1 and takes an entry off one of the passes of m-1.
FAIL if it throws UnknownMember or books the visit for m-2.
