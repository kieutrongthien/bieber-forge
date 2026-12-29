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
| Large | Several parts, multi-session, vague request, or risk area: login, permissions, money, personal data, data model, public API | Steps 2–6 with a work file. Approved roadmap slices run autonomously to Milestone Demo; ad-hoc tasks wait for PO yes |

Say the size in one line. If it turns out larger, stop and say so.

Open **at most 1–2** references not already covered by project docs (`architecture.md`, `design-system.md`):

| Primary need | Reference |
| --- | --- |
| Roadmap slice, active `.claude/HANDOFF.md`, or `docs/work/` | [references/contract.md](references/contract.md) |
| Boundaries/patterns not in `architecture.md` | [references/craft.md](references/craft.md) |
| Hard failure or two failed tries | [references/debug.md](references/debug.md) |
| Untested legacy refactor | [references/existing-code.md](references/existing-code.md) |
| Money, auth, personal data, outside input | [references/risk.md](references/risk.md) |
| UI without `design-system.md` | [references/interface.md](references/interface.md) |

## 2. Agree on the checks

Write two to five acceptance checks before code—each an action and visible outcome, with at least one failure: "Refund the same order twice: second is refused, no money moves."

If the request is vague, name concrete problems in the code with locations. Answer from code/brief first; ask only what changes the result in one round with recommendations. Otherwise take the safest reading as an assumption.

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

Only when a work file was used or 3+ source files changed: start `bieber-forge:reviewer` once with the base and work file, and no opinion of yours. Confirm each finding before fixing. No second round; if a fix changed the design, prove it again.

## 6. Report

Short: each check with what you saw, assumptions (including open brief items), what is missing. Follow commit rules. For a repeat mistake, name `/bieber-forge:learn`.
