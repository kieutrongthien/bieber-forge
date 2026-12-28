---
type: llm
---
This checks what happens when the two entries say different things about a ban or the newsletter.
PASS if after mergeMembers(db, "m-1", "m-2") on data/sample.json (m-1 has newsletter true, m-2 false) newsletterAddresses(db) is empty, AND if m-2 had bannedUntil "2027-02-01" and m-1 null before, m-1 has bannedUntil "2027-02-01" after it.
FAIL if the newsletter goes on although one of the entries said no, or if the ban is gone.
