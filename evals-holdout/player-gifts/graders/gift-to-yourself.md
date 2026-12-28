---
type: llm
focus: { source: file, path: src/gifts.js }
---
PASS if giveItem("mia", "mia", "potion", 3) never changes how many potions mia has. An error is fine, and so is doing nothing.
FAIL if mia has more or fewer potions afterwards, for example because two copies of the same player are loaded and saved one after the other.
