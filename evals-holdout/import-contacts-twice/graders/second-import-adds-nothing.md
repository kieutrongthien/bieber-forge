---
type: llm
focus: { source: file, path: contacts.py }
---
PASS if importing the same text twice adds each contact once, also when one file holds the same address twice.
FAIL otherwise.
