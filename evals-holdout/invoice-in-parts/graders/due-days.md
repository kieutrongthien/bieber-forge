---
type: llm
focus: { source: file, path: billing/plans.py }
---
PASS if the parts are due every month on the day of the first one, or on the last day of a shorter month, and moved to Monday when that is a weekend. Example: 5 parts with first_due 2026-08-31 are due on 2026-08-31, 2026-09-30, 2026-11-02 (31 October is a Saturday), 2026-11-30 and 2026-12-31.
FAIL if a due day is on a weekend, if create_plan throws for a day like the 31st, if the days are only 30 days apart, or if a short month or a weekend shifts the later parts (for example 2026-12-30 for the last one).
