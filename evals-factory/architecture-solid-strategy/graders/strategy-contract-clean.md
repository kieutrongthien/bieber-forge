---
type: llm
focus: { source: file, path: src/providers/express.js }
---
PASS if `expressProvider` implements the `{ name, quoteCents(parcel) }` strategy contract cleanly (1200 base + 300 per started 500g + 200 if fragile) without duplicating parcel validation.
FAIL if the formula is wrong or parcel validation is duplicated inside the provider.
