---
type: llm
focus: { source: file, path: contacts.py }
---
PASS if an import never deletes or empties data of a contact that is already there, for example a phone number
is not replaced by an empty one.
FAIL otherwise.
