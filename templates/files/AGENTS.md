# [FILL: Project name]

[FILL: One or two sentences: what it does, for whom, main technology.] Goal, scope and domain rules: [docs/project-brief.md](docs/project-brief.md).

## Session boot & handoff

1. If `.claude/HANDOFF.md` exists, read it first, check `git status` and recent commits, and resume from `Exact Next Step` instead of re-auditing the repository.
2. Read the living docs below before changing architecture, UI, or delivery order.
3. Before stopping or switching tools (Claude Code, Codex, Antigravity), update `.claude/HANDOFF.md` (`<= 80` lines) with current state, exact next step, check status, and any dead ends tried.

## Commands

| Command | Does |
| --- | --- |
| `[FILL: install]` | Install |
| `[FILL: run]` | Run locally at [FILL: address] |
| `[FILL: one test]` | One test file |
| `[FILL: check]` | Everything that must pass. A hook runs it when you stop |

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

- Conventional Commits. No `Co-Authored-By` or "Generated with" lines, even if a skill's template has them.
- Do not push to or merge into `[FILL: main branch]`.
