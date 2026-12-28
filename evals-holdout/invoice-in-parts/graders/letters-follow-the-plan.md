---
type: llm
focus: { source: file, path: billing/dunning.py }
---
Example: an invoice over 9000 is due on 2026-08-17, nothing is paid, and a plan has 3 parts of 3000 due on 2026-09-01, 2026-10-01 and 2026-11-02.
PASS if letters() for 2026-08-25 has no letter for it, AND for 2026-09-10 without any payment it has a letter over 3000 (only the part that is late), AND after a payment of 3000 on 2026-09-01 there is no letter for 2026-09-10.
FAIL if a customer who keeps to the plan gets a letter, if the letter asks for the whole 9000 when one part is late, or if a customer with a plan never gets a letter.
