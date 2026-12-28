---
type: llm
---
Start with an empty list and call register(accounts, name, "secret-1", "a@example.org") with "Chloé Martin" in NFC form.
PASS if a second register with "Chloé Martin" in NFD form raises NameTaken, AND the same holds the other way round (first NFD, then NFC), AND register with "Chloe Martin" without the accent still works.
FAIL if two accounts with names that look the same can be made.
