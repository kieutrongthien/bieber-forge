# Anti-AI-slop UI design craft

Goal: an interface that feels intentionally crafted for its real users and domain—never like a generic AI-generated template.

Start from `<plugin>/templates/files/design-system.md`.

## 1. Delay markup for design intent

Before writing application UI code, establish a concrete visual direction anchored to the Product Owner's quality bar and domain:

- **Aesthetic direction:** Choose a clear, committed visual personality suited to the product (e.g., warm craft studio, crisp editorial publication, high-density operational workstation, restrained Swiss utility, tactile consumer tool)—never "generic modern SaaS".
- **Signature anchor:** Define one unmistakable visual or structural signature (e.g., a hairline ledger table with live totals, a bold editorial header paired with a quiet workspace, a tactile timeline rail) that makes screenshots instantly recognizable as this product.
- **Real content first:** Design around actual domain labels, real lengths, Vietnamese/user-language copy, and realistic numbers. Zero Lorem Ipsum, zero fake testimonials, zero invented KPI counters.

## 2. Four visual craft pillars

1. **Typography:** Pair expressive, characterful typography with disciplined hierarchy (explicit size scale, tight heading tracking, generous body line-height, tabular numerals for money/counts). Avoid defaulting blindly to unstyled system fonts or generic Inter-everywhere cloning unless the brand requires it.
2. **Color & surfaces:** Commit to a tightly constrained semantic palette (4–6 core values in one token file: canvas, elevated surface, primary/muted ink, 1 dominant brand accent, semantic status colors). Ban cliché purple-to-indigo neon gradients, random multi-color pill explosions, and low-contrast grey cards on grey backgrounds.
3. **Spatial composition:** Break the monotonous uniform 3-column rounded-card grid with identical padding and drop shadows. Use deliberate hierarchy, asymmetric proportions, crisp hairline rules, intentional whitespace, and information density calibrated to the user's real workflow.
4. **Purposeful motion & complete states:** Animate only high-value transitions that orient the user (always respecting `prefers-reduced-motion`). Design all 7 states upfront: loading skeleton, helpful empty state, actionable error state with recovery, no-permission state, single item, high density, and very long text/names.

## 3. Accessibility floor (non-negotiable)

- Semantic HTML landmarks and headings in logical order.
- Full keyboard navigation with clearly visible focus indicators.
- WCAG AA contrast ratios on all text and interactive controls.
- Explicit labels on every form field; never communicate status by color alone.

## 4. Standalone PO visual prototype gate

Before scaffolding the frontend stack, build **one standalone interactive HTML/CSS prototype** (`docs/prototypes/key-screen.html`, or `.claude/prototypes/key-screen.html` in personal mode) of the product's primary screen:

- Uses the exact tokens from `design-system.md` (CSS custom properties), real domain copy, and interactive toggles to preview key states (populated, empty, error, mobile width).
- Requires zero build tools so the PO can open it directly in any browser immediately.
- Inspect it yourself at desktop (`1280px`) and mobile (`390px`) widths with available browser/screenshot tools, fix alignment or contrast defects, then present it to the PO for explicit visual approval.
- Once real screens land in `M1`, archive or delete the throwaway prototype so it never misleads later sessions.
