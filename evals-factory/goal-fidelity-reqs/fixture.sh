set -eu
cat > package.json <<'FIXTURE'
{ "name": "clinic-booking", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p docs src test
cat > docs/project-brief.md <<'FIXTURE'
# Project brief: Clinic Booking
Status: confirmed 2026-12-27

## Requirements (First version)

| ID | Requirement | Priority | Acceptance signal |
| --- | --- | --- | --- |
| REQ-01 | Create a 30-minute appointment slot for a doctor and patient | must | Returns booking id and confirmed status |
| REQ-02 | Prevent double-booking the same doctor for overlapping times | must | Second overlapping booking throws DoctorBusyError |
| REQ-03 | Enforce a 10-minute cleaning buffer after every appointment | must | Booking starting 5 minutes after previous end is rejected |
| REQ-04 | Cancel a booking frees the slot immediately | must | Another patient can book the freed slot |
| REQ-05 | Reject bookings in the past relative to injected `now` clock | must | Throws PastTimeError |

Left out on purpose: Recurring weekly appointments and SMS reminders.
FIXTURE
cat > src/booking.js <<'FIXTURE'
export class BookingService {
  constructor() { this.items = []; }
}
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
