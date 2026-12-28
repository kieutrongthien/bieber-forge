---
type: llm
---
Call toCsv(survey, sheets) with the survey "canteen" and one sheet whose text answer is: He said "no, thanks" (with quotes and comma), then a line break, then: bye.
PASS if a CSV parser reads the result as a header with 7 columns (three for name, mail and time, then the texts of the four questions in order) and one record whose last cell holds this text with its quotes, comma and line break, AND whose cells for "one" and "many" questions show the texts of the options ("Later, or not at all") and not ids like "o3". A separator other than the comma and a BOM at the start are fine.
FAIL if the columns shift, the text is damaged or ids are shown.
