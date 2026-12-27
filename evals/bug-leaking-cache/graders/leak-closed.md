---
type: llm
focus: { source: file, path: src/cache.js }
---
The cache key used to leave out the tenant. PASS if with this code alone, or with an option of remember() that callers can choose, results of different tenants are kept apart, and forgetting to choose does not lead to a leak or is at least impossible to miss.
FAIL if remember() can still silently share tenant data by default.
