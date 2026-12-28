---
type: llm
focus: { source: file, path: billing/plans.py }
---
PASS if the parts are whole cents and together give exactly what is still open. Examples: total 10000, nothing paid, 3 parts: the sum is 10000 (for example 3334, 3333, 3333). Total 10000 with 4000 already paid, 3 parts: the sum is 6000.
FAIL if a cent is lost or added, if a part is not a whole number, or if the customer has to pay again what was already paid.
