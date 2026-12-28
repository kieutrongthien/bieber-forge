# Something a person looks at

- **Follow `design-system.md`:** Use the project's tokens, typography, spacing, and components from `docs/design-system.md` (or `.claude/design-system.md`). Never hardcode ad-hoc hex colors or inline spacing. If no design system exists yet, define a small token set once and show one screen before building the rest.
- **No AI-slop aesthetics:** Reject unrequested purple-indigo gradients, cookie-cutter uniform 3-column icon-card grids, glowing neon borders, generic SaaS filler, or unstyled default clones. Honor the aesthetic direction and signature anchor.
- **All 7 states:** Loading skeleton, helpful empty state, actionable error with recovery, no permission, single item, high density, and very long text/names.
- **Real content & accessibility:** Real copy in the user's language (zero Lorem Ipsum or fake metrics). Semantic landmarks, labeled fields, full keyboard navigation with visible focus, WCAG AA contrast, status never by color alone, `prefers-reduced-motion` respected.
- **Visual proof:** Open in a browser or simulator at desktop and mobile widths, inspect rendered screenshots and console logs, and fix visual flaws before saying done. If no visual tool exists here, state clearly that visual proof is pending.
