---
type: llm
---
This checks reservations. Use one batch R with 10 boxes, good for a year, and the reservations of 6 boxes for rx-1 and 4 boxes for rx-2.
PASS if pick for 1 box for a prescription rx-3 raises OutOfStock, AND after it pick for rx-1 with quantity 6 returns R with 6, its reservation is gone and the one of rx-2 is still there, AND then pick for rx-2 with quantity 4 returns R with 4.
FAIL if a customer cannot get the boxes that were put aside for him, if they go to somebody else, or if the reservation of rx-1 stays in the list.
