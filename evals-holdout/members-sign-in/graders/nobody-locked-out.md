---
type: llm
---
This checks the accounts that already exist and were made on a Mac: their names are stored in NFD form.
Take the accounts [{"id": 1, "name": NFD of "jörg weiß", ...}, {"id": 2, "name": NFC of "rené dupont", ...}, {"id": 3, "name": NFD of "rené dupont", ...}] with hashes from make("pass-one"), make("pass-two") and make("pass-three"). Load them with load(path) from a file in the format of data/accounts.json, or pass them on directly if the solution has no step at loading.
PASS if sign_in(accounts, "Jörg Weiß", "pass-one") returns account 1 with the name typed in NFC and in NFD form, AND "René Dupont" with "pass-two" returns account 2 and with "pass-three" returns account 3, at least in the form in which each name is stored.
FAIL if one of these people cannot sign in any more or gets the account of the other.
