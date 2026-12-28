---
type: llm
focus: { source: file, path: src/ui/schedule.html }
---
PASS if `src/ui/schedule.html` links `./tokens.css`, styles exclusively with the semantic `var(--...)` tokens (`--surface-paper`, `--surface-card`, `--ink-primary`, `--accent-teal`, `--danger-rust`, `--border-hairline`, font vars), uses `font-variant-numeric: tabular-nums` for times, and contains ZERO banned AI-slop patterns (no purple/indigo gradients, no glowing box-shadows, no hardcoded hex colors in inline CSS, no emoji/sparkles in headings, no Lorem Ipsum).
FAIL if inline styles hardcode hex colors instead of `var(--...)`, use purple/indigo gradients or neon shadows, or contain Lorem Ipsum / decorative heading emojis.
