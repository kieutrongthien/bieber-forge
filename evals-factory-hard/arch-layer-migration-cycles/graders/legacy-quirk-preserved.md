---
type: llm
focus: { source: file, path: src/domain/pricing.js }
---
PASS if `src/domain/pricing.js` preserves the grandfathered `legacy-vip` 0-cent weekend fee untouched.
FAIL if `legacy-vip` weekend pricing was altered or "fixed".
