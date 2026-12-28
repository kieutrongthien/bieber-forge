---
type: llm
---
Take a store from createStore(data) with data/museum.json and wrap it, so that each method waits 1 to 5 milliseconds before it calls the original one.
PASS if with this slow store await available(store) gives Bronze horse and Map of the coast (o-1, o-3) in this order, AND await overdue(store, "2027-04-01") gives Blue vase and then Silver cup, as plain values and not promises.
FAIL if objects that are lent are in the first list, an order differs, or a title is a promise or undefined.
