---
name: init
description: Set up a new or half-finished project for agent work. Installs companion plugins, interviews the user until the goal is clear, then writes instructions, skills and hooks.
disable-model-invocation: true
argument-hint: "[what you want to build, or what you were asked to do here]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/scan.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/companions.mjs" status *)
---

# Set up this project

The user ran this because a project is empty, or because they just joined one that is half finished. The result is a project where an agent knows the goal, knows the few rules it could not guess, and is stopped by a machine when its work is broken.

Input from the user, may be empty: $ARGUMENTS

Plugin folder, written `<plugin>` in the reference files: `${CLAUDE_PLUGIN_ROOT}`

Talk to the user in the language they write in, in full plain sentences, also when a plugin such as Caveman asks for a shorter style. Write files in English unless the project already uses another language or the user asks for one.

Principles that decide every choice below:

- **A check beats a sentence.** If a rule can be a test, a lint rule, a hook or a permission rule, make it that. Prose is for what a machine cannot check.
- **Write only what the code cannot say.** An agent can read the folder tree. It cannot read why, for whom, or what must never happen.
- **Facts are your job, decisions are the user's.** Never ask what a file, a command or a search can answer. Never decide silently what only the user can know.
- **Little, then more.** Every line that loads in each session costs attention. `/bieber-forge:learn` adds rules when a real mistake shows they are needed.

Do the stages in order and tell the user in one line which one you are in. Ask with the AskUserQuestion tool where it exists: the answer comes back in the same turn, and the user can click.

## 1. Look

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/scan.mjs" .` It only reads. Then take the first case that fits:

- `setup.brief` is set and `setup.briefConfirmed` is false: an earlier interview stopped halfway. Read the brief, keep `setup.mode`, and go on at stage 4 with the open questions.
- `setup.briefConfirmed` is true: this project is set up. Say so, show `setup.findings`, and ask what the user wants: repair it (follow `/bieber-forge:doctor`), change the goal (stage 4, for the parts that change), or finish what is missing. Do not start over.
- `kind: "existing"`: before asking anything, read the README, the existing instruction files, the CI configuration, the main entry points and the last 30 commits. Then run the test or build command you found, if it runs locally and touches no shared database or service. Write down what really happened, not what the docs claim.
- `kind: "new"`: there is nothing to read yet.

Give the user a short picture: what this is, what works, what is broken.

## 2. Ground rules

Settle these in one round, each with your recommendation:

1. **Shared or personal.** Shared: the setup is committed and teammates get it. Personal: everything stays out of git. Recommend personal when the repository belongs to someone else or several people work in it who have not agreed to this.
2. **git**, only if `git.isRepo` is false: may you run `git init`? Recommend yes. Without git there is no way back from a bad change.
3. **Companion plugins.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/companions.mjs" status --dir .` and name each one you offer: what it does, what it adds to every session (`alwaysOn`), your advice. Offer missing `core` plugins, fitting `stack` plugins, and `optional` ones only with a reason from this project. Mention `needsFound: false` (another program must be installed) and `requires`. They are other people's code and run on the user's machine, so install only what the user approved. A plugin that is disabled was probably switched off on purpose: ask before `claude plugin enable`.
4. **Starting mode** of those with `modeEnv`: recommend Caveman off (called when wanted) and Ponytail on.

Then, in this order:

```
git init                                    # if agreed
node "${CLAUDE_PLUGIN_ROOT}/scripts/apply.mjs" --dir . --mode <shared|personal> --prepare --env CAVEMAN_DEFAULT_MODE=off
node "${CLAUDE_PLUGIN_ROOT}/scripts/companions.mjs" install <id>... --scope <scope> --dir .
```

`--prepare` hides a personal setup from git before the first file is written. `--env` is the user's own taste and always stays on their machine. The scope is `project` for a shared setup, `local` for a personal one, `user` if the user wants a plugin everywhere. Report a failed install as it is and go on: nothing below needs a companion. The user can type `/reload-plugins` later.

## 3. A new project: look around first

Only for `kind: "new"`. If the idea is a known kind of product, spend a few searches on how good ones solve it and what usually goes wrong, so that your questions are worth answering. Skip this for a small tool.

## 4. Interview

Read [references/interview.md](references/interview.md) and follow it. It fills the project brief, which starts from `${CLAUDE_PLUGIN_ROOT}/templates/files/project-brief.md`. The brief goes to `docs/project-brief.md` in a shared setup and to `.claude/project-brief.md` in a personal one.

If a companion plugin has its own interview or brainstorming skill, do not start it. This interview replaces it.

Done when no `[OPEN]` is left in the brief **and** the user has said the brief is right. Your own feeling that you understand is not enough. Write no other project file before that.

## 5. Propose the setup

Read [references/setup.md](references/setup.md) and [house-rules.md](house-rules.md). Show the user one table: each file, rule, hook and skill you want to add, and the fact from the brief or the scan that calls for it. Drop every row without such a fact. Show changes to existing files as a diff.

Done when the user has agreed. They may cut rows. Do not argue for them twice.

## 6. Write and wire

Write the instruction files as `references/setup.md` says. Edit existing files, never replace them, and keep what still holds. Then run `apply.mjs` with `--dry-run`, read the result, and run it for real:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/apply.mjs" --dir . --no-attribution --protect-branch main \
  --check "<one command that proves the project works>" --check-ignore "*.md" \
  --format "ts,vue=npx prettier --write {file}" \
  --ask "Edit(./src/payments/**)" --ask "Bash(<deploy command> *)"
```

- Pass `--check` only with a command you ran in this session and saw pass. If the project's checks fail today, wire the part that passes and note the rest in the brief under known problems.
- Leave `--check` out if there is no code yet. The hook is installed anyway and asks for the command as soon as code exists.
- If the whole check takes over two minutes, wire a fast one (types, lint, unit tests) and leave the full one to CI.
- `--check-ignore` names files the check does not read. Leave it out if a test or linter reads them.
- Repeat `warnings` from the output to the user and solve them, for example a `.gitignore` that keeps the hooks from teammates.

## 7. Prove it

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" .` Fix every error in files you wrote. Errors in files of the team go to the user as a list, with your advice. Do not change those files to make the audit quiet.
2. If a check is wired: break one thing on purpose, run `echo "{}" | node .claude/hooks/forge-check.mjs`, and see exit code 2. Undo it, run again, and see exit code 0. Check with `git status` that nothing is left behind.
3. Run each command you wrote into `AGENTS.md`, or mark it as not tried.

Say plainly what you could not prove.

## 8. First version

Only for a new project. Offer to build it now, and wait for the answer: the smallest version that runs from end to end, one real path through every layer the brief names, with the structure that the "one way to do each thing" section settled, and one check command that covers types, lint and a test of that path. Nothing beyond it. When the check passes, wire it with `apply.mjs --check`, and do stage 7 again.

If the user wants to do it later, say that the hook will ask for the check command once there is code.

## 9. Hand over

In a few lines: what now exists, what is enforced by a machine, what is only written down, what is still unknown, and the first task. Then tell the user what is theirs to do:

- Type `/run-skill-generator` once the project runs. Claude Code then records how to start it, and its own `/run` and `/verify` use that.
- `/bieber-forge:learn` when the agent makes a mistake it should never repeat, `/bieber-forge:doctor` to check the setup now and then.

Commit only if the user asks.
