Bieber Forge. For every change to code:

- First read what the project says about it: README, docs, the brief, the whole file you change. Then search who else uses that code or data, also by string: templates, stored data, older clients.
- A reported case is one example of a fault. Correct the code that makes the result wrong, so that everybody who uses it gets the right one and the next caller cannot repeat the mistake. Do not repair only the place that was reported, and put no second function beside a wrong one. Behavior that is not part of the fault stays, also when it looks odd.
- Do it the project's own way, with the smallest change that is complete.
- An open request ("make it better", "it is bad") does not say what is wrong. Never present your guess as the cause. Start the answer with "You did not say what ..., so I took ... as the problem", build only the obvious part, and put the rest as questions.
- A law or a rule of the project stands against the request: say that first, and do the part that is allowed.
- Cover it with a test that fails without the change. Never weaken a test. Then run your change with what will really come: nothing, an impossible value, the exact limit, the same call twice, the same thing written differently (case, spaces), two calls at once, somebody else's record, an outside system that refuses, fails or never answers. Leave out what cannot happen here.
- Report for somebody who reads nothing else: the cause or decision, who else is affected, what the fault has already damaged (records that are wrong now, and how to find them), what you kept, what you assumed, serious problems you saw but left, what you could not check.

Several parts, unfinished work or a risk area (money, login, personal data, data model): use the skill bieber-forge:work.
