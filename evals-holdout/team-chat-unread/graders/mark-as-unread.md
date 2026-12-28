---
type: llm
---
This checks that the menu entry "Mark as unread" still works.
In a new chat ann posts m1, m2 and m3 to "general", and bob calls markRead with m3.id.
PASS if markUnread(chat, "bob", "general", m2.id) makes unreadCount(chat, "bob", "general") 2, AND markUnread(chat, "bob", "general", m1.id) makes it 3, AND markRead with m3.id makes it 0 again.
FAIL if the count stays 0 after markUnread or one of the numbers differs.
