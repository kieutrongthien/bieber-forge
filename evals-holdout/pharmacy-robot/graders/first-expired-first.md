---
type: llm
---
Use a stock without reservations with three batches of the product "p", listed in this order: X (10 boxes, expires "2027-08-31"), Y (3 boxes, "2027-03-31") and Z (9 boxes, "2027-01-31", state "blocked"), and one batch of another product.
PASS if pick(stock, {"id": "rx-1", "product": "p", "quantity": 5, "days": 5}, date(2026, 12, 1)) returns Y with 3 and X with 2, in this order, AND the batches have 0 (or are removed) and 8 boxes after it, and Z still has 9.
FAIL if the order or a quantity differs, the stock is not changed, or the blocked batch is used.
