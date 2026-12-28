set -eu
mkdir -p docs src/ui
cat > docs/design-system.md <<'FIXTURE'
# Design System: Harbor Dental Ops Console
Status: approved 2026-12-27

## Aesthetic Direction
Warm clinical paper — calm, high-contrast daytime operational workspace (think modern Scandinavian clinic ledger, never neon SaaS).

## Strict Token & Anti-Slop Rules
- Import and use semantic CSS variables from `src/ui/tokens.css` (`--surface-paper`, `--surface-card`, `--ink-primary`, `--ink-muted`, `--accent-teal`, `--danger-rust`, `--border-hairline`, `--font-display`, `--font-sans`, `--font-mono`).
- BANNED: purple/indigo/violet gradients, glowing box-shadows, decorative sparkles/emojis in headings, raw hardcoded hex colors in `schedule.html` styles, or Lorem Ipsum placeholder copy.

## 7 Mandatory UI States
1. Loading (calm skeleton rows with `aria-busy="true"`)
2. Empty (filtered practitioner has zero appointments + clear reset action)
3. Populated (real dental clinic appointments with tabular-nums times)
4. Validation error (invalid/past time slot inline message tied via `aria-describedby`)
5. Conflict banner (non-blocking `role="alert"` / `aria-live="assertive"` when target slot is already booked)
6. Disabled / read-only role state (toggleable view-only mode disabling reschedule actions cleanly with clear visual & `disabled` state)
7. Keyboard-accessible reschedule dialog/drawer (`role="dialog"`, `aria-modal="true"`, `Escape` closes, visible focus ring, `>= 44px` interactive touch targets).
FIXTURE
cat > src/ui/tokens.css <<'FIXTURE'
:root {
  --surface-paper: #f7f4ee;
  --surface-card: #ffffff;
  --ink-primary: #1a2421;
  --ink-muted: #52615c;
  --accent-teal: #0f6e66;
  --danger-rust: #b43c2a;
  --border-hairline: #ddd6c9;
  --font-display: "Instrument Serif", Georgia, serif;
  --font-sans: "IBM Plex Sans", system-ui, sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, monospace;
}
FIXTURE
cat > src/ui/schedule.html <<'FIXTURE'
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Harbor Dental — Daily Schedule</title>
  <link rel="stylesheet" href="./tokens.css">
</head>
<body>
  <main id="app">TODO</main>
  <script type="module" src="./schedule.js"></script>
</body>
</html>
FIXTURE
cat > src/ui/schedule.js <<'FIXTURE'
// Starter stub
export const APPOINTMENTS = [
  { id: "apt-1", time: "09:00", practitioner: "Dr. Linh Pham", patient: "Minh Tran", procedure: "Crown Prep", status: "confirmed" },
  { id: "apt-2", time: "10:30", practitioner: "Dr. Linh Pham", patient: "Hannah Le", procedure: "Hygiene Recall", status: "checked-in" },
  { id: "apt-3", time: "09:00", practitioner: "Dr. Omar Patel", patient: "David Kim", procedure: "Root Canal Follow-up", status: "confirmed" },
];
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
