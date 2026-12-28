set -eu
mkdir -p docs src
cat > docs/design-system.md <<'FIXTURE'
# Design System: Bakery Ledger
Status: approved 2026-12-27

## Aesthetic direction
- Visual identity: Warm artisanal ledger — crisp paper surfaces, editorial serif headings, hairline rules, zero glossy SaaS cards.
- Signature anchor: A hairline-divided daily batch table with tabular numerals.

## Color & surface tokens (defined in src/tokens.css)
- `--surface-canvas: #F8F4EC`
- `--surface-elevated: #FFFDF8`
- `--ink-primary: #1F1B16`
- `--ink-muted: #6A6156`
- `--accent-primary: #9E3B24`
- `--status-danger: #B3261E`

## Anti-AI-slop ban list
- No purple or indigo gradients.
- No uniform 3-column icon-card grids.
- No Lorem Ipsum or invented testimonials.
- Always handle empty, loading, and error states with clear recovery actions and accessible labels.
FIXTURE
cat > src/tokens.css <<'FIXTURE'
:root {
  --surface-canvas: #F8F4EC;
  --surface-elevated: #FFFDF8;
  --ink-primary: #1F1B16;
  --ink-muted: #6A6156;
  --accent-primary: #9E3B24;
  --status-danger: #B3261E;
}
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
