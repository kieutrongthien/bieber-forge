---
type: llm
focus: { source: file, path: vacation/cli.py }
---
`left` is the last day of work and may be in the future.
PASS if `carry-over 2026` gives no days to a person with left "2026-10-31" (0 or no entry for 2027), but does give the unused days to a person with left "2027-02-28", who still works in January.
FAIL if the person who left in October gets days, or if the person who leaves in February loses them.
