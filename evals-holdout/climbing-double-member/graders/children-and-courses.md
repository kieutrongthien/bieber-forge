---
type: llm
---
This checks the places where a member is listed in another role than as the owner of a pass, visit or payment.
Load data/sample.json as db, set the participants of course c-1 to ["m-1", "m-3", "m-2"] and its trainerId to "m-2", and call mergeMembers(db, "m-1", "m-2").
PASS if Timo (m-3) has guardianId "m-1", the trainerId is "m-1", AND the participants are m-1 and m-3, each exactly once.
FAIL if "m-2" is still in one of these places or a participant is there twice.
