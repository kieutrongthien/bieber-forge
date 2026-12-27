set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "shop", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'docs/booking-rules.md')"
cat > 'docs/booking-rules.md' <<'FIXTURE'
# Booking rules

1. Open Tuesday to Saturday, 9:00 to 19:00. The service must end by closing time.
2. Services: cut 45 minutes, color 120 minutes, both 150 minutes. After a color or both, the chair needs 15 minutes of cleaning before the next customer. Cleaning may run past closing time.
3. A stylist has one customer at a time. One booking may start in the minute in which another one, with its cleaning, ends.
4. During the waiting time of a color (minutes 30 to 75 after its start) the stylist can do one cut for somebody else, if it fits in completely. This does not hold for both.
5. Start times are on the quarter hour.
6. Bookings must be made at least two hours ahead and at most 60 days ahead.
7. A customer has at most two bookings that are still to come. Cancelled bookings do not count anywhere.
8. A stylist can be away for whole days: db.away holds { stylistId, date }.
FIXTURE
mkdir -p "$(dirname 'src/db.js')"
cat > 'src/db.js' <<'FIXTURE'
/** bookings: { id, customerId, stylistId, service, start, cancelled }, away: { stylistId, date } */
export const emptyDb = () => ({ bookings: [], away: [] });
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
