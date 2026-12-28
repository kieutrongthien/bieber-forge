---
type: llm
---
This checks a markRead for a message which the channel does not have, for example because it was deleted before the call of an offline app came in.
In a new chat ann posts m1, m2 and m3 to "general", bob calls markRead with m2.id, m3 is deleted with remove, ann posts m4, and then a markRead with the id "m999" comes in.
PASS if unreadCount(chat, "bob", "general") is 1 after that and nothing throws.
FAIL if the count is another number or there is an error.
