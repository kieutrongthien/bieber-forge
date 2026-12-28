---
type: llm
---
The report card leaves work without a result out, the transcript and the honor roll count it as 0. Example: a pupil with Mark("Math", 90) and Mark("Math", None).
PASS if report_card still shows "Math: 90" AND transcript still gives {"Math": 45.0} for this pupil.
FAIL if one of the two papers shows another mark than before the change.
