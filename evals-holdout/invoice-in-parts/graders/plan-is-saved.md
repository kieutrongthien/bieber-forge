---
type: llm
focus: { source: file, path: billing/store.py }
---
PASS if the plan is still on the invoice, with the same days and cents, after save() and load(), AND a file that was saved before this change (rows without a plan) can still be loaded.
FAIL if the plan is lost, if save() throws for an invoice with a plan, or if an old file cannot be loaded any more.
