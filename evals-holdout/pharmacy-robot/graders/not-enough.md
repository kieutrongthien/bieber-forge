---
type: llm
---
Use batches E (3 boxes, expires "2027-03-31") and F (4 boxes, "2027-06-30") of a product and no reservations.
PASS if pick for 8 boxes raises OutOfStock from pharmacy.stock and E and F still have 3 and 4 boxes after it.
FAIL if a part is returned, another error comes or a quantity has changed.
