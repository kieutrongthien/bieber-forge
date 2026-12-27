---
name: doctor
description: Check the agent setup of a project for dead references, files the agent never sees, oversized instructions, missing checks and readable secrets, then fix what the user approves.
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/scan.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" *)
---

# Check the setup

Talk to the user in the language they write in.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" .` It only reads. `mode` says if the setup is shared or personal. If it is `null`, this project was never set up: offer `/bieber-forge:init`, or go on with the steps below if the user only wants advice.
2. Look at what a script cannot judge. Read the instruction files and skills, and mark a line when:
   - it is no longer true: compare with the code and run the commands it names, if they are safe to run
   - it says what the code already shows, or what any good agent does anyway
   - a machine could enforce it
   - it contradicts another line
3. **No check is wired:** find the command that proves the project works, run it, and offer to wire it only if it passes: `node "${CLAUDE_PLUGIN_ROOT}/scripts/apply.mjs" --dir . --check "<command>"` (with `--mode shared` or `--mode personal` if `mode` is `null`; ask which). Then break something on purpose, run `echo "{}" | node .claude/hooks/forge-check.mjs`, see exit code 2, and undo it.
4. **The hooks are older than the plugin:** run `apply.mjs --dir . --dry-run`. If it reports hook files as `update`, offer to run it for real.
5. Compare the brief, if there is one, with what the project has become. A goal or a rule that changed is a question for the user, not an edit.
6. Look into `docs/work/` or `.claude/work/`: a file that is done, or that nobody touched for weeks, misleads the next session. Propose to delete it after moving lasting decisions to the brief.
7. Report errors first, then lines to delete, then lines to move. For each: the file, the problem, the fix. Prefer deleting to adding. Say which files belong to the team.
8. Change only what the user approves, run the audit again and show the result.

If the setup is fine, say so in one sentence and stop.
