# Risk areas

The checks and the test cases must cover the lines that apply. Read the code that is there before you decide that a line does not apply.

| Area | Must hold |
| --- | --- |
| Input from outside | Validated on the server. Never put together into SQL, a shell command, HTML or a file path by hand |
| Permissions | Checked on the server for each object, not only for the page: user A asks for the record of user B by its id |
| Login and secrets | The framework's own way, nothing self-made. Passwords only as a slow hash. No secret in code, logs, error messages or the client |
| Money | Integers or decimals, never floats. One place that rounds. The same request twice has one effect. Two requests at once cannot both pass the balance check |
| Personal data | Only what is needed, not in logs, and a way to delete it |
| Data model | A migration that runs on a copy with real-looking data. The version that runs now must still work after it: add, fill, switch, and remove only in a later release |
| Outside systems | A timeout, a decision on retry, and what the user sees when it is down. Test against a fake or a test account, never the live one |
| New dependency | It exists under exactly this name, is maintained, and is really needed |

Anything that cannot be undone (deleting data, sending messages, moving money, running a migration on a shared database) needs the user's yes for that one action.
