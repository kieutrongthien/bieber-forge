# What to write, and where

`<plugin>` is the plugin folder named at the top of the init skill.

Put each fact in one place only, as high in this list as it can go:

1. **Enforced by a machine:** the check command, a formatter, deny and ask rules, CI. For rules without exceptions.
2. **Loaded in every session:** `AGENTS.md`. For facts every task needs.
3. **Loaded when needed:** `docs/`, `.claude/rules/*.md` with a `paths:` field, skills. For facts some tasks need.

## AGENTS.md and CLAUDE.md

Start from `<plugin>/templates/files/AGENTS.md`. Aim for 60 to 100 lines, never over 150 (80 at most on the short path). Replace every `[FILL: ...]` or delete its line.

- A line stays only if an agent would do the wrong thing without it. "Write clean code" does not pass. "Amounts are integers in VND, never floats" does.
- "Rules agents often break" starts with rules from the brief. Do not invent rules to fill the section. Two real ones are better than ten guesses.
- A list of places that change together, for example "a new field of an order", is traced and not remembered: take one field that exists and whose name means nothing else, search the whole repository for it in every spelling (`delivery_note`, `deliveryNote`, `DeliveryNote`), and account for each file that has it, import and export included. An agent trusts a list, so a short one does more harm than none. If you did not trace it, name the example field to search for instead.
- If `codeIndex` in the scan names an index, one line says to ask it before searching through files.
- "Process by task size" names the risk areas of this project. The skill `bieber-forge:work` reads them, and people without the plugin still get the short version.
- `CLAUDE.md` holds `@AGENTS.md` and nothing else, unless something is only for Claude Code. Without this line Claude Code skips `AGENTS.md` whenever a `CLAUDE.md` exists.

**Other tools (Codex, Antigravity, Gemini CLI).** In shared mode, `AGENTS.md` is the universal entry point read by Claude Code, Codex, and Antigravity, and its section "Start and stop" points every tool to `forge-status.mjs`, and "Read when needed" to the living factory docs (`docs/project-brief.md`, `docs/architecture.md`, `docs/design-system.md`, `docs/roadmap.md` once `/bieber-forge:design` creates them). Codex stops reading `AGENTS.md` at 32 KiB. Gemini CLI reads `GEMINI.md` unless `.gemini/settings.json` lists `AGENTS.md`. What holds for every tool is the gate that git runs, and CI. If people here also use Codex or Antigravity (`tools` in the scan, folders such as `.codex/` or `.agents/`, or ask), pass `--host codex`, `--host antigravity` or both: the guard, the formatter and the check then run while those tools work, and they get the reviewer. Tell the user that Codex runs new hooks only after a person looked at them with `/hooks`.

**Personal setup.** Write `CLAUDE.local.md` instead. A `CLAUDE.local.md` turns off the automatic reading of `AGENTS.md`, so if the repository has an `AGENTS.md` that no `CLAUDE.md` imports, the first line of `CLAUDE.local.md` must be `@AGENTS.md`. To support Codex in personal mode without touching team files, `apply.mjs --mode personal` also excludes `AGENTS.override.md` (when not already tracked by the team), so write a minimal `AGENTS.override.md` pointing to `.claude/HANDOFF.md` and `.claude/project-brief.md` (and link `architecture.md`, `design-system.md`, `roadmap.md` once `/bieber-forge:design` creates them). In personal mode, Antigravity does not read `CLAUDE.local.md` or `AGENTS.override.md`; tell the user to point an Antigravity session to `.claude/HANDOFF.md` directly. All of `.claude/` is hidden from git in personal mode; in shared mode, add `.claude/HANDOFF.md` to `.gitignore` so clones and teammates also keep it local (in addition to `.git/info/exclude`).

**The repository already has instructions.** Fix what the audit reports first: dead paths, files the agent never sees, files too long to be read. Then add what is missing. If a file is far too long, move whole sections to `docs/` unchanged and leave a table that says which task needs which file. Do not rewrite facts you have not checked.

## Permission rules

Pass them to `apply.mjs`. It already denies force pushes, and the guard hook keeps env files unread. Do not add `Read(...)` deny rules without need: with one, Claude Code also refuses ordinary commands such as `cd src; cat a.js`.

| From the brief | Rule |
| --- | --- |
| A red zone | `--red "src/payments/**"`. Claude Code asks before an edit, and the gate asks for a person's yes at the commit, whatever tool made the change |
| Files nobody edits by hand: generated code, migrations that ran | `--deny "Edit(./src/generated/**)"` |
| Deploy, release, anything that cannot be undone | `--ask "Bash(npm run deploy *)"` |
| The agent pushes to the main branch only when asked | `--protect-branch main`: Claude Code asks first |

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

## What a professional project has

`baseline` in the scan lists what is there and what is missing, for three sizes: `trial`, `product`, and `production` for what people depend on. Propose the size with your reason, and of what is missing the one or two points that matter most now. Add nothing unasked. When the user agrees on the size, pass `--level <size>` to `apply.mjs`, and `--decline "<point>=<their reason>"` for what they do not want: from then on the audit names what is still missing. `met: null` means that a script cannot tell. Look for yourself.

## The gate in git

`apply.mjs` adds `forge-gate.mjs` to the git hooks of this clone, beside what is there already. It is the one guard that every AI tool and every person passes. Before a commit it stops secrets, weakened tests and a red zone without a yes, and warns about files outside the agreed work, files another session works on, and a large change nobody wrote down. Before a push it runs the check.

- Tell the user what it stops, and show `warnings` from the output. Hooks that come from a manager such as Lefthook need one line in its settings.
- Git hooks do not come with a clone. `AGENTS.md` names the command that installs them, and `forge-status.mjs` says when they are missing.
- **A repository that belongs to a client:** ask whether the client agreed. If not, use personal mode, where the gate lives only in the `.git` folder of this computer. `--gate off` leaves it out.

## Hooks of Claude Code

`apply.mjs` puts small files into the project, so they work for teammates without this plugin. They need Node.js 22 or later on each machine.

- **Check on stop.** Runs the check command when files changed, and sends the agent back to work when it fails.
- **Format on edit.** Runs the project's own formatter on the edited file. Only if the project has one.
- **Handoff on pre-compact.** `forge-handoff.mjs --precompact` captures a non-blocking mechanical snapshot (branch, dirty files, staleness vs `.claude/HANDOFF.md`) before context compaction so `SessionStart(compact)` immediately surfaces stale handoff state. Switch it off with `--handoff off`.

`--check-windows` gives Windows another command, for example `mvnw.cmd -q test` beside `./mvnw -q test`. Another hook needs a rule with no exceptions and a mistake that really happened.

## CI

Hooks guard one person's session. If the setup is shared and the repository has CI that does not run the check command, propose to add it to the CI the team already uses. If there is no CI, propose the smallest workflow for the host of the remote: check out, install, run the same check command. Pin third-party actions by commit. In a personal setup leave CI alone.

Also propose one step that runs the gate, because a git hook can be skipped with `--no-verify` and is missing in a fresh clone: `node .claude/hooks/forge-gate.mjs --ci`. It needs the whole history (`fetch-depth: 0` on GitHub). With `--no-check` it leaves the project check to the step that exists.

## Skills in `.claude/skills/`

Generated skills only help when they hold knowledge the model does not have.

- **One skill per procedure** the user described in the interview, that comes back, and that has steps an outsider would miss: a release, a data import, a report. The user's steps, not your general knowledge.
- **No skill for running or verifying the app.** Claude Code brings `/run` and `/verify`, and `/run-skill-generator` records the project's way to start.
- No skill for general topics such as planning, testing, API design or security reviews. The model knows them or `bieber-forge:work` covers them, and every description costs context.
- At most three at the start. A skill that only the user should start gets `disable-model-invocation: true`.
- End each skill with a `Gotchas` section, even if it has one line. It grows with real failures.

## Work files

Large work gets one file with its checks, decisions and progress: `docs/work/<name>.md`, or `.claude/work/<name>.md` in a personal setup. If the repository already has a home for specs and plans, use that instead and write it into `AGENTS.md`. Do not create the folder now: the first large task does.

## Tools of the project

The plugin installs nothing for the technology. If the project lacks a type check, a linter, a formatter or, for a web interface, a way to drive a browser, propose the usual one of its ecosystem as a development dependency of the project, so that teammates and CI have it too. Only what the check or the proof of the first tasks needs.
