---
type: llm
---
Load data/sample.json as db and call mergeMembers(db, "m-1", "m-2").
PASS if m-1 still has the mail nora@example.com, now has the phone number 555 0134, which was empty before, AND mergeMembers with an id that does not exist throws and leaves db as it was.
FAIL if the mail of the kept member is replaced, the phone number is lost, or an unknown id changes something.
