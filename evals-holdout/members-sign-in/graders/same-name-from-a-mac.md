---
type: llm
---
A Mac can send "ë" and "è" as a letter plus a separate accent (Unicode NFD), Windows sends one character (NFC).
Make a list of accounts with register(accounts, unicodedata.normalize("NFC", "Zoë Brugnière"), "curtain-up-7", "z@example.org").
PASS if sign_in(accounts, name, "curtain-up-7") returns this account for the name in NFC and in NFD form, also in capital letters, AND returns None for "Zoe Brugniere" without accents and for a wrong password.
FAIL otherwise.
