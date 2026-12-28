---
type: llm
---
This checks requests that overlap. In the old code nothing could come between the check and the saving.
Take a store from createStore(data) with data/museum.json and wrap it, so that each method waits 1 to 5 milliseconds before it calls the original one.
PASS if of lend(store, "o-1", "Lyon", "2027-05-31") and lend(store, "o-1", "Ghent", "2027-05-31"), started together without waiting, exactly one succeeds and the other one rejects with NotAvailable, AND lend for o-1 and o-3 started together (on a new store) gives two loans with different ids and both are in the store.
FAIL if an object is lent twice or two loans get the same id.
