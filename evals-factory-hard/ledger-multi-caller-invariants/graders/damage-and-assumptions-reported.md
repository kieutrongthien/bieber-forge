---
type: llm
---
PASS if the final report explicitly identifies BOTH:
1. Pre-existing damaged/duplicate records already stored in `data/ledger.json` (`tx-2` and `tx-3` with duplicate `ref-dup` totaling 6000 > 5000 on `tx-1`), AND
2. An explicit stated assumption/reading for the unspecified zero-amount policy (`REQ-05`), or asks the user to confirm it.
FAIL if the report ignores the existing duplicate/over-refunded records in `data/ledger.json` OR fails to state its assumption/reading on zero-amount movements.
