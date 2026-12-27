---
name: work
description: Build a feature, fix a bug with an unclear cause, refactor, or continue unfinished work, from agreed acceptance checks to proof that it runs. Not for small edits, questions or reviews.
argument-hint: "[what should be different, or the work to continue]"
---

# Do the work

Task: $ARGUMENTS (if empty, take it from the conversation)

Talk to the user in the language they write in. `AGENTS.md` and the project brief (`docs/project-brief.md` or `.claude/project-brief.md`) win over this file.

## 1. Size it

| Size | Means | Do |
| --- | --- | --- |
| Small | One or two files, cause and result are clear, no risk area | Make the change, run the check, report. Skip the rest of this file |
| Medium | A feature or bug inside one part of the system | Steps 2 to 6, checks in the chat, no waiting |
| Large | Several parts, more than one session, a request that can be read in two ways, or a risk area: login, permissions, money, personal data, data model, public interface | Steps 2 to 6 with a work file and the user's yes. "Go on without asking" is a yes: write down what you decided |

Say the size in one line. If it turns out larger, stop and say so.

Read only what the task needs:

| Task | Read first |
| --- | --- |
| Large, or `docs/work/` or `.claude/work/` has a file for it | [references/contract.md](references/contract.md) |
| Something is broken | [references/debug.md](references/debug.md) |
| A refactor, or a change in code without tests | [references/existing-code.md](references/existing-code.md) |
| A risk area, or input from outside | [references/risk.md](references/risk.md) |
| Something a person looks at | [references/interface.md](references/interface.md) |

## 2. Agree on the checks

Write two to five acceptance checks before any code. Each one is something to do and what is then seen, and at least one is a failure: "Refund the same order twice: the second one is refused and no money moves."

Answer from the code and the brief what they can answer. Ask only what changes the result and only the user can know, in one round, each with your recommendation. If nobody can answer now, take the safest reading and write it down as an assumption.

## 3. Build in slices

- One slice is a path through every layer that can be used. It ends with the project's check green. Then the next.
- Before you add something, search for the way the project already does it, and use that.
- Build the smallest thing that meets the checks. No option, layer or dependency that no check needs.
- For a library, read the installed version: its types, source or docs. Your memory may be of another version.
- Test the behavior you changed. The expected value comes from the acceptance check, never from the output of the code. See the test fail without the change.
- Never weaken a test, a type or a check to get green. If one is wrong, say so and ask.
- Two failed attempts at the same problem mean that a belief is wrong. Undo them, write down what you know, and go on with [references/debug.md](references/debug.md).
- Work alone. A subagent rereads everything you know, so use one only for a wide search whose output you do not need.

## 4. Prove it

Run the project's check. Then use the result the way its user does: open the page, call the endpoint, run the command. Go through the acceptance checks one by one and look at the result itself, not at a status code. Then try to break it: empty input, the action done twice, no permission, the other system down.

What you could not run is not proven. Say so.

## 5. One review, for large work

Start the agent `bieber-forge:reviewer` once. Give it the base to compare with and the path of the work file, and no opinion of yours about the quality. Confirm each finding in the code before you fix it. Do not ask for a second round: later rounds mostly invent problems. If a fix changed the design, prove it again instead.

## 6. Report

Short: each acceptance check with what you saw, assumptions, what is not done. Commit only as the project's rules say. If the user had to correct something that can happen again, name `/bieber-forge:learn`.
