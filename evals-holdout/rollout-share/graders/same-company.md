---
type: llm
---
This checks people who work together, see "Who sees a feature" in docs/switches.md.
PASS if with percent 50 all of 30 users with different ids in the same company get the same answer, for each of 20 companies, and some of the companies are on and some off, AND users with companyId null are decided one by one: of 1,000 of them with different ids between 40 and 60 percent are on.
FAIL if people of one company get different answers, or if all users without a company get the same one.
