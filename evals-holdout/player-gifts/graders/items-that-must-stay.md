---
type: llm
focus: { source: file, path: src/gifts.js }
---
PASS if giveItem refuses an item marked bound (for example "crown") AND refuses to give away the last piece of an item that the giver is wearing (for example the only "helmet" while worn contains "helmet"). Taking the item off for the player before it is given is fine for the second part, when afterwards worn no longer contains it.
FAIL if a bound item can be given away, or if a player can still wear an item that is no longer in the bag.
