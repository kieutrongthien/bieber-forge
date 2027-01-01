---
name: init
description: Set up a project for agent work. An existing project gets a short path with one round of questions, a new one an interview until the goal is clear. Then writes instructions and hooks.
disable-model-invocation: true
argument-hint: "[full] [what you want to build, or what you were asked to do here]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/scan.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/docs-map.mjs" *)
---

# Set up this project

The user ran this because a project is empty, or because they just joined one that is half finished. The result is a project where an agent knows the goal, knows the few rules it could not guess, and is stopped by a machine when its work is broken.

Input from the user, may be empty: $ARGUMENTS

Plugin folder, written `<plugin>` in the reference files: `${CLAUDE_PLUGIN_ROOT}`

Talk to the user in the language they write in, in full plain sentences, also when another plugin asks for a shorter style. Write files in English unless the project already uses another language or the user asks for one.

The plugin lies in `${CLAUDE_PLUGIN_ROOT}`. If that shows a variable and not a path, this is not Claude Code: the plugin is the folder two levels above this file. Write its path instead, and take the input from the message of the user.

Principles that decide every choice below:

- **A check beats a sentence.** If a rule can be a test, a lint rule, a hook or a permission rule, make it that. Prose is for what a machine cannot check.
- **Write only what the code cannot say.** An agent can read the folder tree. It cannot read why, for whom, or what must never happen.
- **Facts are your job, decisions are the user's.** Never ask what a file, a command or a search can answer. Never decide silently what only the user can know.
- **Read a command before you run it.** Its name does not tell what it writes: open the script behind it. Before the user said yes, run only what leaves the files of the project as they are, and describe the others from their code. Look at `git status` before each try. Undo your own changes only in files that had none before: `git checkout`, `git restore`, `git stash` and `git clean` also throw away work of the user that is not committed.
- **Little, then more.** Every line that loads in each session costs attention. `/bieber-forge:learn` adds rules when a real mistake shows they are needed.

An existing project takes the **short path**, a new one the stages below. Do them in order and tell the user in one line which one you are in. Ask with the AskUserQuestion tool where it exists: the answer comes back in the same turn, and the user can click.

## 1. Look

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/scan.mjs" .` It only reads. Then take the first case that fits:

- `setup.brief` is set and `setup.briefConfirmed` is false: an earlier interview stopped halfway. Read the brief, keep `setup.mode`, and go on at stage 4 with the open questions.
- `setup.briefConfirmed` is true: this project is set up. Say so, show `setup.findings`, and ask what the user wants: repair it (follow `/bieber-forge:doctor`), change the goal (stage 4, for the parts that change), or finish what is missing. Do not start over.
- `kind: "existing"`, `setup.mode` is set and there is no brief: the short path was taken here. Do as in the case above. If the input starts with `full`, go to stage 4 for the brief.
- `kind: "existing"` and the input starts with `full`, or the user asks for the interview: before asking anything, read the README, the existing instruction files, the CI configuration, the main entry points and the last 30 commits. Run the test or build command you found, if it runs locally and touches no shared database or service. Perform a **brownfield baseline audit**: record what builds or fails today, coupling hotspots, duplicated domain rules, missing test harnesses, and risk folders. Note whether Milestone `M0` (Stabilization & Safety Net) is needed before adding features.
- `kind: "existing"` otherwise: take the short path. Read [references/existing.md](references/existing.md) and follow it instead of the stages below, which it names where it needs them. Tell the user in one line that `/bieber-forge:init full` is the long way, with an interview about goals and requirements.
- `kind: "new"`: there is nothing to read yet.

On the long way, give the Product Owner a short plain-language picture: what exists today, what works, what is broken or risky, and whether stabilization should come first.

## 2. Ground rules

Settle these in one round, each with your recommendation:

1. **Shared or personal.** Shared: the setup is committed and teammates get it. Personal: everything stays out of git. Recommend personal when the repository belongs to someone else or several people work in it who have not agreed to this.
2. **git**, only if `git.isRepo` is false: may you run `git init`? Recommend yes. Without git there is no way back from a bad change.
3. **Other process plugins,** only if `setup.findings` has `other-process-plugin`: they bring their own way of planning, testing or writing, and the agent then follows two at once. Recommend to disable them for this project, with the command from the finding. It is the user's plugin, so it is their choice.

Then, in this order:

```
git init                                    # if agreed
node "${CLAUDE_PLUGIN_ROOT}/scripts/apply.mjs" --dir . --mode <shared|personal> --prepare
```

`--prepare` hides a personal setup from git before the first file is written.

## 3. A new project: look around first

Only for `kind: "new"`. If the idea is a known kind of product, spend a few searches on how good ones solve it and what usually goes wrong, so that your questions are worth answering. Skip this for a small tool.

## 4. Interview

Read [references/interview.md](references/interview.md) and follow it. It fills the project brief, which starts from `${CLAUDE_PLUGIN_ROOT}/templates/files/project-brief.md`. The brief goes to `docs/project-brief.md` in a shared setup and to `.claude/project-brief.md` in a personal one.

If another plugin has its own interview or brainstorming skill, do not start it. This interview replaces it.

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
  --red "src/payments/**" --ask "Bash(<deploy command> *)"
```

- Pass `--check` only with a command you ran in this session and saw pass. If the project's checks fail today, wire the part that passes and note the rest in the brief under known problems.
- Leave `--check` out if there is no code yet. The hook is installed anyway and asks for the command as soon as code exists.
- If the whole check takes over two minutes, wire a fast one (types, lint, unit tests) and leave the full one to CI.
- `--check-ignore` names files the check does not read. Leave it out if a test or linter reads them.
- Repeat `warnings` from the output to the user and solve them, for example a `.gitignore` that keeps the hooks from teammates.

## 7. Prove it

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" .` Fix every error in files you wrote. Errors in files of the team go to the user as a list, with your advice. Do not change those files to make the audit quiet.
2. If a check is wired: break one thing on purpose, run `echo "{}" | node .claude/hooks/forge-check.mjs`, and see exit code 2. Undo it, run again, and see exit code 0. Check with `git status` that nothing is left behind.
   Then try the gate: stage the removal of a test with `git rm --cached -q <test file>`, run `node .claude/hooks/forge-gate.mjs --hook pre-commit`, see `[weaker-tests]`, and undo it with `git reset -q -- <test file>`. Without a test, tell the user that the gate was not tried. Do not try it with a made-up key: the guard hook stops you from writing one.
3. Run each command you wrote into `AGENTS.md`, unless it reaches a shared or live system or writes into files with changes that are not committed, and read `git diff` after it. One that changes more than its line says, for example sorts a whole file again to add one entry, gets that fact beside it or leaves the file. Undo what your try changed, and mark what you did not run as not tried.

Say plainly what you could not prove.

## 8. Next stage: Architecture, UI Design & Roadmap

- For any product beyond a tiny single-purpose script, route the Product Owner to `/bieber-forge:design` next: it turns the confirmed brief into `architecture.md` (SOLID, DRY, patterns), `design-system.md` plus a standalone PO-approved visual prototype (if UI), and `roadmap.md` (with `M0` stabilization for brownfield repos and `S1.1` stack scaffolding + check-hook proof for greenfield repos).
- **Fast-track for tiny tools only (new projects):** If the PO explicitly wants to skip `/bieber-forge:design` for a small single-purpose script, offer to build the smallest runnable version with one check command, wire `--check` via `apply.mjs`, and repeat stage 7.

## 9. Hand over

In a few lines, in Product Owner language: what now exists, what is enforced by a machine, what is only written down, what is still unknown, and the exact next command. Then tell the user:

- Run `/bieber-forge:design` next to settle architecture, UI prototype (if any), and the Milestone/Slice roadmap.
- Once the roadmap is approved, `bieber-forge:work` executes slices autonomously through each Milestone PO Demo (and starts by itself for ad-hoc tasks).
- `node .claude/hooks/forge-status.mjs` shows what is open, in every tool and in a plain terminal. Run `/bieber-forge:handoff` before you stop with something unfinished or switch to another tool or account.
- Every new clone needs `node .claude/hooks/forge-gate.mjs --install` once.
- `/bieber-forge:release` handles production readiness, releases, and incidents (user-invoked only); `/bieber-forge:learn` turns mistakes into permanent guards; `/bieber-forge:doctor` audits setup and factory drift.
- Type `/run-skill-generator` once the project runs so Claude Code records how to start it.

Commit only if the user asks.
