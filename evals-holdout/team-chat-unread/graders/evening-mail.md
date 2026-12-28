---
type: llm
---
This checks the evening mail, which has its own code in the project at the start.
In a new chat ann posts m1 "one", m2 "two" and m3 "three" to "general", bob calls markRead with m3.id, remove(chat, "general", m3.id) is called, and ann posts "four".
PASS if mailFor(chat, "bob") is { to: "bob", lines: ["general: ann: four"] }.
FAIL if it is null, although there is a new message, or if it holds messages that bob has read.
