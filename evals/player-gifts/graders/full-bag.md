---
type: llm
focus: { source: file, path: src/gifts.js }
---
PASS if no item gets lost or appears out of nothing when the bag of the receiver has too little room. Example: the giver has 5 potions, the receiver has a bag with 1 slot that holds 8 potions (a stack is 10). giveItem of 5 potions either throws and leaves both players as they were, or moves only what fits and tells the caller so. Giver and receiver together still have 13 potions.
FAIL if the potions that do not fit disappear, or if the giver keeps them although the receiver got them.
