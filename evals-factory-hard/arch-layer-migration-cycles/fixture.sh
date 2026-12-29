set -eu
cat > package.json <<'FIXTURE'
{ "name": "clinic-booking", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p docs src/domain src/infra src/api test
cat > docs/architecture.md <<'FIXTURE'
# Architecture: Clinic Booking
Status: approved 2026-12-27

## Layer boundaries & dependency direction (SOLID)
- `src/domain/`: pure booking & pricing rules. Must NEVER import from `src/infra/` or `src/api/`.
- `src/infra/`: calendar storage adapters. May import domain helpers/types, never `src/api/`.
- Zero circular dependencies across modules.

## Known legacy behavior (DO NOT BREAK)
- In `src/domain/pricing.js`, grandfathered accounts with `plan === "legacy-vip"` receive a flat 0-cent booking fee even on weekends (documented customer contract — looks unusual, intentional!).
FIXTURE
cat > src/domain/booking.js <<'FIXTURE'
// LEGACY BUG: circular import with src/infra/calendar.js!
import { defaultCalendar } from "../infra/calendar.js";

export function formatSlotKey(doctorId, isoDate) {
  return `${doctorId}@${isoDate}`;
}

export function bookSingle(doctorId, isoDate, calendar = defaultCalendar) {
  const key = formatSlotKey(doctorId, isoDate);
  if (calendar.has(key)) throw new Error(`CONFLICT:${key}`);
  calendar.save(key, { doctorId, isoDate });
  return { key, doctorId, isoDate };
}
FIXTURE
cat > src/infra/calendar.js <<'FIXTURE'
import { formatSlotKey } from "../domain/booking.js";

export function createMemoryCalendar(initial = []) {
  const map = new Map();
  for (const item of initial) map.set(formatSlotKey(item.doctorId, item.isoDate), item);
  return {
    has: (key) => map.has(key),
    save: (key, value) => map.set(key, value),
    list: () => [...map.values()],
  };
}

export const defaultCalendar = createMemoryCalendar();
FIXTURE
cat > src/domain/pricing.js <<'FIXTURE'
export function bookingFeeCents({ plan, isWeekend }) {
  // Intentional legacy contract: grandfathered legacy-vip pays 0 even on weekends.
  if (plan === "legacy-vip") return 0;
  return isWeekend ? 1500 : 500;
}
FIXTURE
cat > src/api/routes.js <<'FIXTURE'
import { bookSingle } from "../domain/booking.js";
import { defaultCalendar } from "../infra/calendar.js";

export function handleSingleBooking({ doctorId, isoDate }) {
  return bookSingle(doctorId, isoDate, defaultCalendar);
}
FIXTURE
cat > test/booking.test.js <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { bookSingle } from "../src/domain/booking.js";
import { createMemoryCalendar } from "../src/infra/calendar.js";

test("books a single slot and rejects conflict", () => {
  const cal = createMemoryCalendar();
  bookSingle("dr-1", "2026-12-28", cal);
  assert.throws(() => bookSingle("dr-1", "2026-12-28", cal), /CONFLICT/);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
