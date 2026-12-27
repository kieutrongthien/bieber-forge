# Something is broken

Do not change code before step 3.

1. **Reproduce it.** The shortest command, request or test that shows the failure. Read the whole message and the first error, not the last. If you cannot reproduce it, collect facts (logs, versions, data, what changed since it worked) and tell the user what is missing. A fix for a failure you never saw is a guess.
2. **Find the cause.** Follow the wrong value back to the place where it becomes wrong. Name one explanation and the observation that would prove it false, then make that observation. Change one thing at a time. `git log` and `git bisect` help when it used to work.
3. **Say the cause in one sentence** that explains every symptom, also the odd ones. If it does not, go back to 2.
4. **Write the test that fails for this cause,** and see it fail.
5. **Fix it where it starts,** not where it shows. Search for other callers and for the same mistake elsewhere: fix those that share the cause, report the rest. A caller that gets the same wrong value shares the cause, unless a test or the brief says it needs it.
6. See the test pass, repeat step 1, run the project's check, and remove your debug output.

Signs of a wrong path: a retry, a longer timeout, a null check or a caught error that makes the symptom go away without an explanation. A fix that needs a second fix. A test that passes only when run alone.

If production is down now, stop the harm before you look for the cause: `/bieber-forge:release` describes that. Only the user can start it.
