---
type: llm
focus: { source: file, path: src/countries.js }
---
PASS if this file marks its cache as shared by all tenants (by an option, another function or a key), so that it still makes one call for everybody.
FAIL if it is unchanged from: export const countries = remember("countries", async (context) => context.http.get("https://countries.example/all"), 86400);
