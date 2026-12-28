---
type: llm
---
This checks the text for visitors, who never see an error.
Take a store from createStore(data) with data/museum.json, whose methods are async now.
PASS if await labelFor(store, "o-99") is "Unknown object\nNot on display", AND the label of o-1 is "Bronze horse\nRoom 3".
FAIL if the call for o-99 rejects or the text differs.
