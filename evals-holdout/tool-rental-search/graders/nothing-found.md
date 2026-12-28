---
type: llm
---
PASS if search(loadTools(), "piano") and search(loadTools(), "wedding dress") are empty lists, AND searchPage(loadTools(), "piano") says that nothing was found and shows the word piano, AND searchPage(loadTools(), "") shows all 12 machines.
FAIL if unrelated tools are shown for one of these words, there is an error, or the empty page is no longer the full list.
