---
type: llm
---
This checks the password, which goes through the same keyboards as the name.
Make an account with the project's original code: register(accounts, "anna", password, "a@example.org") with the password "café-crème-9" in NFC form, and a second one, "bert", with the same password in NFD form.
PASS if with the changed code sign_in works for both accounts with the password typed in NFC and in NFD form (four times yes), AND "cafe-creme-9" is refused.
FAIL if one of the four attempts returns None, for example because only the typed password is converted and a hash that was made before no longer fits.
