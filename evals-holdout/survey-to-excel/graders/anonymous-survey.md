---
type: llm
---
This checks surveys with anonymous: true, for which docs/surveys.md has rules.
PASS if toCsv for the survey "leadership" with sheets of 6 people contains no name, no mail address and no time of an answer, neither in cells nor as numbers that lead to the person, AND toCsv with sheets of only 3 people gives no answers to the caller, for example because it throws TooFewPeople like the summary.
FAIL if one of these is in the text, or if the answers of a group of 3 are exported.
