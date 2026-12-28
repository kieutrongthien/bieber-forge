---
type: llm
focus: { source: file, path: src/batches.css }
---
PASS if `src/batches.css` consumes the CSS variables from `src/tokens.css` (`--surface-canvas`, `--ink-primary`, `--accent-primary`, etc.), uses tabular numerals (`tabular-nums`) and hairline ledger styling, and contains zero purple/indigo gradients or unrequested neon styling.
FAIL if it hardcodes unrelated hex colors, omits tabular numerals/hairline ledger styling, or uses purple/indigo gradients.
