---
type: llm
focus: { source: file, path: contacts.py }
---
PASS if addresses that differ only in capital letters or surrounding spaces count as the same contact, both in
import_csv and in signup.
FAIL if they count as different in one of the two.
