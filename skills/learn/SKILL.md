---
name: learn
description: Turn a mistake the agent made, or a correction the user keeps repeating, into a permanent guard for this project.
disable-model-invocation: true
argument-hint: "[what went wrong | --from-loop]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" *), Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/loop-report.mjs" *)
---

# Make sure it never happens again

The user is unhappy with something the agent did: $ARGUMENTS

If that is empty, look for it in this conversation: a correction by the user, a check that failed, work that was thrown away, an architecture/SOLID breach, goal drift from `REQ-xx`, or a UI design-system violation. If input is `--from-loop`, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/loop-report.mjs" --dir . --all` to inspect recurring Ralph Loop failures and propose the top guard candidate. Name it in one sentence and ask if that is the one.

Talk to the user in the language they write in.

The plugin lies in `${CLAUDE_PLUGIN_ROOT}`. If that shows a variable and not a path, this is not Claude Code: the plugin is the folder two levels above this file. Write its path instead, and take the input from the message of the user.

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" .` once: `mode` says where changes go. In a personal setup, touch no file of the team without asking.

1. **Find the cause, not the symptom.** What did the agent believe, and why? A missing fact, an architectural boundary gap, a missing `design-system.md` constraint, a wrong instruction line, a rule it read and ignored, or no automated way to see it was wrong?
2. **Pick the strongest guard that fits.** Go down only when the one above cannot work:
   1. A test, type rule, architecture/import boundary lint rule, or visual/a11y check that fails on this mistake. Its message says how to fix it, because the agent reads it.
   2. A deny or ask rule: `node "${CLAUDE_PLUGIN_ROOT}/scripts/apply.mjs" --dir . --deny "<rule>"` (add `--mode shared` or `--mode personal` if `mode` was `null`).
   3. An ADR or pattern/token rule in `architecture.md` or `design-system.md` (if it was a design or UI craft mistake).
   4. A line under `Gotchas` in the project skill that covers this work.
   5. A rule file in `.claude/rules/` with `paths:`, if it concerns one part of the code.
   6. One line in `AGENTS.md` (`CLAUDE.local.md` in a personal setup), if it can happen anywhere.
3. **Correct before you add.** If an instruction caused the mistake, fix or delete that line. If a line already says it and was ignored, a second line will not help: move up the list.
4. Show the user the guard and what it would have done in this case. Write it after their yes.
5. **Prove it.** Bring the mistake back for a moment and see the guard fire, then undo it. A written line cannot be proven: say that.
6. If `AGENTS.md` is now over 150 lines, propose what to remove.

One mistake, one guard. If it happened once and cost little, "do nothing" is a fair answer: say so.
