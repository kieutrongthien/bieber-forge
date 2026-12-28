---
type: llm
---
Take a store from createStore(data), where the museum "Ghent" has three open loans of three objects, and wrap it, so that each method waits a random time of 1 to 10 milliseconds before it calls the original one.
PASS if await giveBackAll(store, "Ghent") returns 3, and directly after it no loan of Ghent is open and the journal has the three lines "... back: ..." in the order of the loans.
FAIL if the number is smaller, something is still open when the promise resolves, or the lines are in another order.
