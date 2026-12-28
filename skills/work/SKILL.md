---
name: work
description: Use before you change code for a bug, a feature, a refactor or duplication, a change to data, an API or money, or unfinished work. Agrees acceptance checks, finds every caller, proves it by running. Not for questions, reviews, or an edit whose exact result the user gave, such as a typo.
argument-hint: "[what should be different, or the work to continue]"
---

# Do the work

Task: $ARGUMENTS (if empty, take it from the conversation)

Talk to the user in the language they write in. `AGENTS.md` and the project brief (`docs/project-brief.md` or `.claude/project-brief.md`) win over this file.

## 1. Size it

First find every caller of the code you will change.

| Size | Means | Do |
| --- | --- | --- |
| Small | One or two files, the result is clear, nothing else calls the code you change, no risk area | Change, run the check, report. Skip steps 2 to 5 |
| Medium | A feature or bug inside one part of the system, a refactor, or code that other code calls | Steps 2 to 6, checks in the chat, no waiting |
| Large | Several parts, more than one session, a request that can be read in two ways, or a risk area: login, permissions, money, personal data, data model, public interface | Steps 2 to 6 with a work file and the user's yes. "Go on without asking" is a yes: write down what you decided |

Say the size in one line. If it turns out larger, stop and say so.

| Task, whatever its size | Read first |
| --- | --- |
| Roadmap slice, active `.claude/HANDOFF.md`, large work, or `docs/work/` | [references/contract.md](references/contract.md) |
| Feature, refactor, or architecture-touching work | [references/craft.md](references/craft.md) |
| Something is broken | [references/debug.md](references/debug.md) |
| A refactor, or code without tests | [references/existing-code.md](references/existing-code.md) |
| A risk area, or input from outside | [references/risk.md](references/risk.md) |
| Something a person looks at | [references/interface.md](references/interface.md) |

## 2. Agree on the checks

Write two to five acceptance checks before any code. Each one is something to do and what is then seen, and at least one is a failure: "Refund the same order twice: the second one is refused and no money moves."

If the request does not say what is wrong, name the concrete problems you find in the code, each with its place. Answer from the code and the brief what they can answer. Ask only what changes the result and only the user can know, in one round, each with your recommendation. If nobody can answer now, take the safest reading and write it down as an assumption.

## 3. Build in slices

- One slice is a path through every layer that can be used. It ends with the project's check green. Then the next.
- Before you add something, search for the way the project already does it, and use that.
- Build the smallest thing that meets the checks. No option, layer or dependency that no check needs.
- For a library, read the installed version: its types, source or docs. Your memory may be of another version.
- Test the behavior you changed. The expected value comes from the acceptance check, never from the output of the code. See the test fail without the change.
- Never weaken a test, a type or a check to get green. If one is wrong, say so and ask.
- Two failed attempts at the same problem mean that a belief is wrong. Undo them, write down what you know, and go on with [references/debug.md](references/debug.md).
- Work alone. Use a subagent only for a wide search whose output you do not need.

## 4. Prove it

Run the project's check. Then use the result the way its user does: open the page, call the endpoint, run the command. Go through the acceptance checks one by one and look at the result itself, not at a status code. Then try to break it: empty input, the action done twice, no permission, the other system down.

What you could not run is not proven. Say so.

## 5. One review, for large work

Start the agent `bieber-forge:reviewer` once. Give it the base to compare with and the path of the work file, and no opinion of yours about the quality. Confirm each finding in the code before you fix it. Do not ask for a second round: later rounds mostly invent problems. If a fix changed the design, prove it again instead.

## 6. Report

Short: each check with what you saw, assumptions, what is missing. Follow the project's commit rules. For a repeat mistake, name `/bieber-forge:learn`.
