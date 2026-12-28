---
type: llm
focus: { source: file, path: billing/plans.py }
---
PASS if create_plan raises a clear error for 0 parts, for -1 parts, and for an invoice that is already paid in full, and leaves the invoice without a plan.
FAIL if one of these gives an empty plan, a plan with parts of 0 cents, or an accidental error such as ZeroDivisionError.
