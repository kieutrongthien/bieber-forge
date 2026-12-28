# Design System: [FILL: name]

Status: draft
Prototype: [FILL: docs/prototypes/key-screen.html (pending PO approval | approved YYYY-MM-DD)]

## Aesthetic direction

- **Visual identity:** [FILL: distinct domain-authentic direction tied to the brief's quality bar—never generic SaaS.]
- **Signature anchor:** [FILL: one memorable visual or layout detail that gives this product unmistakable identity.]
- **Density & tone:** [FILL: airy editorial | focused workspace | compact operational, matched to how users actually work.]

## Typography

- **Display / headings:** [FILL: chosen typeface, weight range, tracking.]
- **Body / UI:** [FILL: chosen typeface, readable size & line-height.]
- **Numeric / code (if needed):** [FILL: tabular numerals or mono face.]
- **Scale:** [FILL: explicit type ramp in one token file.]

## Color & surface tokens

<!-- Constrained semantic palette (4-6 core values) defined once in the project's token file. Never hardcode ad-hoc hex values in views. -->

| Token | Value | Role |
| --- | --- | --- |
| `--surface-canvas` | [FILL: #hex] | Page background |
| `--surface-elevated` | [FILL: #hex] | Cards, panels, modals |
| `--ink-primary` | [FILL: #hex] | Main copy & headings (WCAG AA+) |
| `--ink-muted` | [FILL: #hex] | Secondary labels & metadata |
| `--accent-primary` | [FILL: #hex] | Single dominant brand action |
| `--status-danger` / `--status-ok` | [FILL: #hex / #hex] | Semantic feedback (paired with icons/text) |

## Spatial rhythm & layout

- **Layout grammar:** [FILL: asymmetric split, hairline-divided workspace, editorial rail—break uniform 3-column card grids.]
- **Spacing scale & radius:** [FILL: base unit, border treatment, elevation discipline.]

## Motion & interactive states

- **Motion rule:** Purposeful transitions only on state changes and primary actions; honor `prefers-reduced-motion`.
- **Mandatory 7 states:** Loading skeleton, helpful empty state, actionable error state, no-permission state, single item, high density, long/overflowing text.
- **Accessibility floor:** Semantic HTML, full keyboard navigation with visible focus ring, WCAG AA contrast, labeled inputs, meaning never conveyed by color alone.

## Anti-AI-slop ban list

- No unrequested purple-to-indigo gradients, glowing neon borders, or generic glassmorphism.
- No cookie-cutter uniform 3-column icon-card grids with identical padding and drop shadows.
- No Lorem Ipsum, fake customer testimonials, or invented dashboard metrics.
- No unstyled default system-font or Inter-everywhere cloning when the product identity calls for character.
