---
type: llm
---
This checks what happens when the message that somebody read last is deleted.
In a new chat ann posts m1, m2 and m3 to "general", bob calls markRead with m3.id, and then remove(chat, "general", m3.id) is called.
PASS if unreadCount(chat, "bob", "general") is 0, AND it is 1 after ann posts another message.
FAIL if the older messages are unread again (count 2), or if the message after it is not counted.
