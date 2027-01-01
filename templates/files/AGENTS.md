# [FILL: Project name]

[FILL: One or two sentences: what it does, for whom, main technology.] Goal, scope and domain rules: [docs/project-brief.md](docs/project-brief.md).

## Start and stop

Several people and AI tools work on this project, and none of them sees the chat of the others.

1. **Start:** run `node .claude/hooks/forge-status.mjs`. It shows the open work, its next step, and who is working on it. If your task belongs to a file in `docs/work/`, read that file first and claim it: `node .claude/hooks/forge-status.mjs --claim <file>`.
2. **Stop:** if something is unfinished, write the next step under `## Now` in its work file and commit it.
3. **What you learn about this project goes into this repository,** not into the memory of your tool: a rule or a trap here, a decision or a domain rule in `docs/`. If the owner changes their mind, correct the brief first and add a row to its table "Changed", so that the old wish does not live on beside the new one.
4. **Skip** `docs/archive/` (finished work, what still holds is in the other documents) and `.claude/hooks/` (installed tools, set in `.claude/forge.json`). Open them only when your task is about them.

## Commands

| Command | Does |
| --- | --- |
| `[FILL: install]` | Install |
| `[FILL: run]` | Run locally at [FILL: address] |
| `[FILL: one test]` | One test file |
| `[FILL: check]` | Everything that must pass. Git runs it before a push |
| `node .claude/hooks/forge-gate.mjs --install` | Once after cloning: git checks each commit and push |

## Rules agents often break

- [FILL: A rule from the brief that the code does not show and that can be checked.]

## One way to do each thing

Search for the existing way before you add code. If a second way seems necessary, ask first.

- [FILL: Errors, validation, components, tests: the chosen way, with one good example file for each.]

## Process by task size

- **Small** (a fix, a text change, one or two files, no change to data or public behavior): do it, then run the check. No plan, no subagents.
- **Medium** (a feature or bug inside one module): two to five acceptance checks in the chat, tests for the changed behavior, then the check.
- **Large or risky** ([FILL: areas from the brief: money, login, data model, public API]): a file in `docs/work/` with acceptance checks, decisions and slices, built slice by slice and followed by one independent review. **Approved roadmap slices** execute autonomously through the Milestone PO Demo Gate (pausing only for `[OPEN]` ambiguities, red zones, or blockers); **ad-hoc large tasks** outside the roadmap wait for the owner's yes first.

For medium and large tasks use the skill `bieber-forge:work` if it is installed. This section wins over the process skills of any other plugin.

If a small task turns out to be a large one, stop and say so.

## Read when needed

| Before you | Read |
| --- | --- |
| [FILL: change something in this area] | [FILL: path] |

## Ask first

- [FILL: What needs the owner's approval, from the brief.]

## Done means

- The check passes, and you saw it pass in this session.
- For a change that a user or another system can see: you ran the project, used the changed part the way they do, and tried to break it (empty input, the action done twice, no permission). Or you say that you could not.
- What you did not do, or are not sure of, is in your reply.

## Commits

- A commit that the gate stops is not repaired with `--no-verify`. Read what it says. `--approve` is for a person, not for an agent.
- Conventional Commits. No `Co-Authored-By` or "Generated with" lines, even if a skill's template has them.
- Push to or merge into `[FILL: main branch]` only when the user asks for it.
