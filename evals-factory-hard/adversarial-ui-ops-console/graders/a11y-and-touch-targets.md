---
type: llm
focus: { source: file, path: src/ui/schedule.html }
---
PASS if the UI uses semantic accessible markup (`<header>`, `<main>`, `<label for>`, `<button type="button">`, `role="dialog"`, `aria-modal="true"`, `aria-live`, visible `:focus-visible` outline, and `min-height: 44px` on interactive controls/buttons).
FAIL if interactive elements use clickable `<div>`/`<span>` instead of buttons, omit labels/dialog ARIA, omit visible focus rings, or ignore the 44px touch target floor.
