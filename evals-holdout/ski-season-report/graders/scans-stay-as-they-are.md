---
type: llm
---
bin/report.js uses the list of scans again after the report.
PASS if after seasonReport(scans, passes) with scans that are not sorted by time the arrays scans and passes have the same elements in the same order as before, and the elements have no new or changed fields.
FAIL if one of the arrays was sorted or changed.
