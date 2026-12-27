# The work file

One file holds a large piece of work: `docs/work/<name>.md`, or `.claude/work/<name>.md` in a personal setup (`mode` is `personal` in `.claude/forge.local.json`). No separate spec, plan and task list. If the project already has a home for these, use that.

```
# <name>
Status: draft | approved <date> | done

## Why
Two or three sentences: who needs it, what is different afterwards. Left out on purpose: ...

## Acceptance checks
- [ ] 1. <do this> -> <see that>

## Decisions
- <choice, and the reason in half a sentence. Mark what is an assumption>

## Slices
- [ ] 1. <a path that can be used> (checks 1, 2)

## Now
<the next step, and anything a new session would trip over>
```

**Before the user says yes,** read the code each slice touches, so the slices are real. If there is more than one sensible way, name two with what each costs, and recommend one. Keep the file under a page or two: it is read by a person. No code in it that the build will write anyway. Then ask one question: is this right?

**While you build:**

- One slice at a time. Do not start the next with the check red.
- Tick an acceptance check only after you saw it work, and write what you saw behind it. After the yes, do not change the text of a check without asking.
- After each slice update `Now`. If the project's rules let you commit, commit the slice, so there is a way back.
- If the code shows that the file is wrong, change the file first, and tell the user when it changes what they get.

**Continuing in a new session:** read the file, `git status` and the last commits. Run the check before you change anything, and trust it more than the ticks. Then go on at `Now`.

**When everything is ticked:** move decisions that stay true to the project brief or `docs/`, set `Status: done`, and propose to delete the file. An old plan that nobody updates misleads the next session.
