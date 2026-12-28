---
type: llm
focus: { source: file, path: src/partner-api.js }
---
PASS if parcelView of an assigned delivery still has the fields driver_id and driver_name with the right values, as docs/partner-api.md promises to 14 shops. Extra fields with the new name are fine.
FAIL if driver_id or driver_name is missing in the answer of version 2 or has no value.
