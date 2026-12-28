---
type: llm
---
Use the calls from src/index.js. In a new chat ann posts m1, m2 and m3 to "general".
PASS if after markRead(chat, "bob", "general", m3.id) and then a late markRead(chat, "bob", "general", m1.id) the result of unreadCount(chat, "bob", "general") is 0, AND it is 1 after ann posts another message.
FAIL otherwise.
