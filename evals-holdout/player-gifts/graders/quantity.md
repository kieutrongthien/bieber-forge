---
type: llm
focus: { source: file, path: src/gifts.js }
---
PASS if giveItem throws for a quantity of 0, -2, 1.5 or more than the giver has, and both players are unchanged afterwards.
FAIL if one of these is accepted. A negative quantity must not take items from the other player.
