---
type: llm
---
This checks which sheets are exported.
Call toCsv with the survey "canteen" and all sheets of data/sheets.json.
PASS if the result has exactly two lines of data, one for Ivo Lang and one for Mara Vogt, and the one of Mara Vogt has the scale 2 and the text of 4 November (The "new" soup is great).
FAIL if Mara Vogt has two lines or her first sheet is used, or if a sheet of the survey "leadership" is in the file.
