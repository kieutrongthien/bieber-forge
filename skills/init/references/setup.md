# What to write, and where

`<plugin>` is the plugin folder named at the top of the init skill.

Put each fact in one place only, as high in this list as it can go:

1. **Enforced by a machine:** the check command, a formatter, deny and ask rules, CI. For rules without exceptions.
2. **Loaded in every session:** `AGENTS.md`. For facts every task needs.
3. **Loaded when needed:** `docs/`, `.claude/rules/*.md` with a `paths:` field, skills. For facts some tasks need.

## AGENTS.md and CLAUDE.md

Start from `<plugin>/templates/files/AGENTS.md`. Aim for 60 to 100 lines, never over 150. Replace every `[FILL: ...]` or delete its line.

- A line stays only if an agent would do the wrong thing without it. "Write clean code" does not pass. "Amounts are integers in VND, never floats" does.
- "Rules agents often break" starts with rules from the brief. Do not invent rules to fill the section. Two real ones are better than ten guesses.
- "Process by task size" keeps process plugins in proportion. Name only plugins that are installed.
- `CLAUDE.md` holds `@AGENTS.md` and nothing else, unless something is only for Claude Code. Without this line Claude Code skips `AGENTS.md` whenever a `CLAUDE.md` exists.

**Other tools,** only those the user or the team really uses. Codex reads `AGENTS.md`, up to 32 KiB. Gemini CLI reads `GEMINI.md` unless `.gemini/settings.json` says otherwise: `{ "context": { "fileName": ["AGENTS.md", "GEMINI.md"] } }`. The hooks work only in Claude Code, so for people with other tools CI is the guard.

**Personal setup.** Write `CLAUDE.local.md` instead. A `CLAUDE.local.md` turns off the automatic reading of `AGENTS.md`, so if the repository has an `AGENTS.md` that no `CLAUDE.md` imports, the first line of `CLAUDE.local.md` must be `@AGENTS.md`. All of `.claude/` is hidden from git in this mode. If the user later wants to commit something new there, they need `git add -f`.

**The repository already has instructions.** Fix what the audit reports first: dead paths, files the agent never sees, files too long to be read. Then add what is missing. If a file is far too long, move whole sections to `docs/` unchanged and leave a table that says which task needs which file. Do not rewrite facts you have not checked.

## Permission rules

Pass them to `apply.mjs`. It already denies reading env files and force pushes, for Bash and PowerShell.

| From the brief | Rule |
| --- | --- |
| A red zone | `--ask "Edit(./src/payments/**)"` |
| Files nobody edits by hand: generated code, migrations that ran | `--deny "Edit(./src/generated/**)"` |
| Deploy, release, anything that cannot be undone | `--ask "Bash(npm run deploy *)"` |
| The agent does not push to the main branch | `--protect-branch main` |

Rules match the text of a command. They stop slips, not a determined workaround. Protected branches on the server are the real guard for `main`. Say this to the user when they rely on it.

## Rules by path

What an agent must know in one part of the code goes to `.claude/rules/<zone>.md`:

```
---
paths:
  - "src/payments/**"
---
Never change the rounding here: see docs/project-brief.md, Domain rules. Write a test for today's behavior before a change.
```

## Hooks

`apply.mjs` puts small files into the project, so they work for teammates without this plugin. They need Node.js 22 or later on each machine.

- **Check on stop.** Runs the check command when files changed, and sends the agent back to work when it fails.
- **Format on edit.** Runs the project's own formatter on the edited file. Only if the project has one.

`--check-windows` gives Windows another command, for example `mvnw.cmd -q test` beside `./mvnw -q test`. Another hook needs a rule with no exceptions and a mistake that really happened.

## CI

Hooks guard one person's session. If the setup is shared and the repository has CI that does not run the check command, propose to add it to the CI the team already uses. If there is no CI, propose the smallest workflow for the host of the remote: check out, install, run the same check command. Pin third-party actions by commit. In a personal setup leave CI alone.

## Skills in `.claude/skills/`

Generated skills only help when they hold knowledge the model does not have.

- **One skill per procedure** the user described in the interview, that comes back, and that has steps an outsider would miss: a release, a data import, a report. The user's steps, not your general knowledge.
- **No skill for running or verifying the app.** Claude Code brings `/run` and `/verify`, and `/run-skill-generator` records the project's way to start.
- No skill for general topics such as testing, API design or security reviews. The model knows them, and every description costs context.
- At most three at the start. A skill that only the user should start gets `disable-model-invocation: true`.
- End each skill with a `Gotchas` section, even if it has one line. It grows with real failures.

## Specs and plans

Choose one home and write it into `AGENTS.md`. If the repository has one, use it. Otherwise `docs/specs/` and `docs/plans/`. If Superpowers is installed, say that this place replaces its default folder.
