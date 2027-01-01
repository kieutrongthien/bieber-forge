<div align="center">

<img src="assets/logo.svg" width="128" height="128" alt="">

# Bieber Forge

**Keeps a software project clear, from the first request to the handover.**
Whoever opens it, a person or any AI tool, finds the same facts, sees what is unfinished, and does what was asked.

[![CI](https://img.shields.io/github/actions/workflow/status/kieutrongthien/bieber-forge/ci.yml?branch=main&style=flat-square&label=ci)](https://github.com/kieutrongthien/bieber-forge/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-5B6CFF?style=flat-square)](LICENSE)
[![Version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fkieutrongthien%2Fbieber-forge%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&style=flat-square&color=3A72D0)](CHANGELOG.md)
[![Node.js 22+](https://img.shields.io/badge/node-22%2B-3B46C4?style=flat-square)](#requirements)

[How it works](docs/how-it-works.md) · [Customizing](docs/customizing.md) · [Design](docs/design.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

</div>

---

## Why

A coding agent can write a feature in minutes. What it cannot do is guess what the product is for, which mistake would be expensive, or that its own work is broken. With two or three AI tools on one project it gets worse: each has its own memory and its own rules, so the meaning of a request shifts from session to session, and small bugs pile up.

Bieber Forge does that step with you at the start, and keeps the work honest afterwards:

- **One truth for every tool.** What is open, what was asked and what comes next stands in the repository. `forge-status` shows it in any AI tool and in a plain terminal.
- **One gate for every tool.** Git itself stops secrets, weakened tests and broken pushes, and names changes that nobody asked for. Claude Code, Codex, Antigravity and people all pass it.
- **Goal first.** No instructions or hooks are written while a question is open or the brief is not confirmed.
- **Checks before code, proof after it.** Each piece of work starts with a few acceptance checks and ends with somebody having seen them work.
- **Documents that stay true.** The audit finds commands and links that no longer work. When a wish changes, the work that still follows the old one is named.
- **Process follows risk.** A typo is just fixed. A payment change gets a plan you approve, and a second pair of eyes.
- **Checks over prose.** A rule that a machine can enforce becomes a hook, a permission rule or a test. Only the rest is written down.
- **Nothing to remember.** Every session starts with a few rules for changing code. They do not wait for the model to choose a skill.
- **Small on purpose.** It needs no other plugin, adds under 600 tokens to a session, and has [limits that tests enforce](docs/design.md#token-budget).
- **Careful in shared repositories.** Your team's instruction and settings files are edited, not replaced, and you see the change first. A personal mode hides the whole setup from git.

## Requirements

- [Claude Code](https://code.claude.com/docs) and git
- Node.js 22 or later on the `PATH`. The hook of the plugin needs it in every session, and teammates need it for the generated hooks

## Install

From GitHub:

```sh
claude plugin marketplace add kieutrongthien/bieber-forge
claude plugin install bieber-forge@bieber-forge
```

**In Codex and Antigravity** the skills and the rules can be installed too. The installed plugin was not tried in a running session yet, the hooks of a project were, in Antigravity. See [what works where](docs/how-it-works.md#codex-and-antigravity):

```sh
codex plugin marketplace add kieutrongthien/bieber-forge
agy plugin install https://github.com/kieutrongthien/bieber-forge
```

You do not need that to work on a project with several tools. Set it up once from Claude Code: the documents, `forge-status` and the gate in git work for everybody, and `--host` also runs the hooks in the other tools.

From a local clone, replace the first argument with its path:

```sh
claude plugin marketplace add ~/Projects/bieber-forge
```

## Quick start

Open Claude Code in an empty folder, or in a project you just joined:

```text
/bieber-forge:init An online booking tool for small hair salons
```

Then ask for features and fixes as usual. The text after the command is optional. A project that has code already takes a short path: one proposal, one round of questions, no interview. `/bieber-forge:init full` asks for the interview. It runs in the language you write in, and generated files are in English unless you ask otherwise.

## Commands

| Command | Use it | What it does |
| --- | --- | --- |
| `/bieber-forge:init` | Once per project | Existing project: reads it, puts its plans in order, wires its check, writes a short `AGENTS.md`. New project, or `init full`: interviews the PO (`REQ-xx`) first |
| `/bieber-forge:design` | After `init` (or before a major epic) | Produces `architecture.md` (SOLID, DRY, patterns), `design-system.md` + standalone HTML/CSS visual prototype (if UI), and `roadmap.md` traced to `REQ-xx` |
| `/bieber-forge:holdout` | Optional before autonomous milestones | Authors hidden PO black-box acceptance scenarios (external `~/.bieber-forge/holdouts/` by default, or denied `--holdout-dir`) run blindly via `forge-holdout.mjs` |
| `/bieber-forge:work` | For roadmap slices, features, bugs, refactors. Starts by itself, or type it | Runs approved roadmap slices autonomously through Milestone PO Demo (or run `node scripts/factory-loop.mjs --worktree --fallback codex` for isolated fresh-context sessions with Claude/Codex failover), enforces SOLID/UI craft, proves behavior, and runs independent review |
| `/bieber-forge:handoff` | Before you stop with something unfinished, or switch the tool or account (`handoff status` shows what is open). `handoff client` when somebody takes over the project | Writes the next step into the work file in `docs/work/`, where every tool and person finds it. For a client: one page with what runs, what was accepted, who owns which account, and what nobody proved |
| `/bieber-forge:release` | To release, or when production is broken | Runs a 5-part Production Readiness Gate (including `forge-arch.mjs` and `forge-holdout.mjs --all`) with PO Go/No-Go and tested rollback, or stops production harm first |
| `/bieber-forge:learn` | When the agent makes a mistake it should never repeat (`--from-loop` for telemetry) | Finds the cause (or recurring Ralph Loop failures via `loop-report.mjs`) and turns it into the strongest deterministic guard (test, `forge-arch` boundary rule, deny rule, ADR) |
| `/bieber-forge:doctor` | Now and then, and after a model upgrade | Puts scattered plans in order and audits commands, links and references that no longer work, what a project of its size still lacks, stale handoffs, unmapped `REQ-xx` requirements, unlinked factory docs, unprotected holdouts, MCP/rules context bloat, prompt-cache busters, missing checks, competing plugins, and readable secrets |

Only `work` can start by itself. The others run when you type them. Without any command, the [rules of every session](docs/how-it-works.md#the-rules-of-every-session) work in every project (plus an automatic compact handoff digest when `.claude/HANDOFF.md` is active). The plugin also brings `bieber-forge:reviewer`, which audits large or risky work once across 5 dimensions (Goal Fidelity, Safety, SOLID/DRY/Patterns, UI Craft, Proof Integrity).

## How work gets done

| Size | Example | What happens |
| --- | --- | --- |
| Small | A typo, a clear one-file fix that no other code calls | Change, check, done |
| Medium | A feature or bug in one part | Two to five acceptance checks in the chat, build, use the result like its user does |
| Large or risky | Several parts, a vague request, money, login, personal data | One file in `docs/work/` with checks, decisions and slices. Approved roadmap slices run autonomously through the Milestone PO Demo Gate; ad-hoc large tasks wait for PO approval. Build slice by slice, prove, one independent 5-dimension review |

The work file lets a later session, another tool or another person continue without your explaining it again. The reasons for this method, with sources, are in [docs/design.md](docs/design.md).

## What `init` and `design` do

```mermaid
flowchart LR
  A[Scan & audit<br/>read only] -- existing project --> S[One proposal:<br/>plans, check, rules]
  S -- approved --> T[Order & wire<br/>archive, AGENTS.md, hooks]
  A -- "new project, or full" --> B[Ground rules:<br/>shared or personal,<br/>git]
  B --> C[PO Interview<br/>REQ-xx]
  C -- open questions --> C
  C -- brief confirmed --> D[Propose & wire<br/>AGENTS.md, hooks]
  D -- approved --> E["/bieber-forge:design<br/>Architecture, UI prototype,<br/>Roadmap"]
  E -- PO approves --> F["/bieber-forge:work<br/>Autonomous slices<br/>to PO Demo"]
```

On the long way it asks for PO approval when the brief is complete, before wiring the setup, and before starting autonomous slice execution after `/bieber-forge:design`. You can stop during the interview and run the command again later. It continues with the open questions.

## What you get

| File | Purpose |
| --- | --- |
| `docs/project-brief.md` | Not on the short path. PO goal, users, numbered requirements (`REQ-xx`), scope, domain rules, risks, unknowns |
| `docs/architecture.md` | System boundaries (SOLID), pragmatic DRY rules, Design Patterns with exemplar paths, ADRs |
| `docs/design-system.md` | Domain-fit aesthetic direction, semantic tokens, Anti-AI-Slop ban list, 7 states, PO prototype status (UI projects) |
| `docs/roadmap.md` | Milestones (`M0` brownfield stabilization -> `M1` MVP -> Launch) split into vertical Slices traced to `REQ-xx` |
| `.claude/HANDOFF.md` | State of the current milestone on this computer, not in git |
| The git hooks of your clone | The gate before a commit and a push, beside hooks that are there already |
| `AGENTS.md`, `CLAUDE.md` | Universal cross-tool boot protocol, living doc map, and task-size process |
| `docs/work/`, `docs/archive/` | Unfinished work, one file each with the request in its original words. Finished work moves to the archive |
| `.claude/skills/`, `.claude/rules/` | Project procedures and path-scoped rules |
| `.claude/settings.json`, `.claude/hooks/`, `.claude/forge.json` | Permission rules (including hardened repo holdout denies), check hook, format hook, architecture fitness runner (`forge-arch.mjs`), blind holdout runner (`forge-holdout.mjs`), and non-blocking `PreCompact` handoff snapshot |

A personal setup hides everything under `.claude/`, `CLAUDE.local.md`, and untracked `AGENTS.override.md` (for Codex) via `.git/info/exclude`.

The hooks are copied into the project, so they keep working for people who do not have this plugin. [How it works](docs/how-it-works.md) explains each of them.

## Other plugins

Bieber Forge installs and needs no other plugin. Plugins with a process or a writing style of their own, such as Superpowers, Ponytail or Caveman, make the agent follow two systems at once. `init` and `doctor` point them out and show how to switch them off for one project. Plugins that connect a tool, such as Figma, are no problem.

## Status

Version 0.9 is the first official release: for everyday use, in Claude Code first. The scripts and hooks have automated tests, which CI runs on Linux, macOS and Windows.

What was tried in real sessions, with the results in [evals/results/](evals/results/):

- **`init` on existing projects:** two projects, one of them real and worked on as a copy. Nothing was written before the owner agreed in the final round, all links still worked, and the gate stopped the faults that were put in on purpose.
- **One task across two tools:** Claude Code planned a feature and built half of it, Antigravity finished it from the repository alone. 13 of 14 points.
- **Small and hard tasks:** not worse than Claude Code without a plugin, and not measurably better either: 91.2% against 89.2% on 34 small tasks with Haiku 5.5, and 96% for both on three hard ones with Sonnet, at about 20% more cost. Where a mistake is expensive, a larger model helps more than a plugin. [docs/design.md](docs/design.md#what-the-evals-show) has the tables.

Known limits:

- **Codex** was not tried in a real session. Its hooks are tested with the input that its documents describe. In Antigravity the hooks of a project were tried, the installed plugin was not.
- **The long way is less proven than the short one.** The interview, `design`, `release` and the loop (`factory-loop.mjs`) have tests, but no production project went through all of them yet. The Gemini runner of the loop was never run.
- **The gate and the guard stop slips, not attackers.** `git commit --no-verify` skips the gate, and only its step in CI catches that. Protect `main` on the server, and use a container where you need real isolation.
- **The check is only as good as the check command of the project.** In Codex and Antigravity it runs while the agent works only with `apply.mjs --host`. Without that, it runs at the push and in CI.
- **Worktrees in Claude Code:** an edit in another worktree, made from the main folder, meets the red zone and the check only at the commit and the push.

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems as described in [SECURITY.md](SECURITY.md).

## License

[Apache License 2.0](LICENSE), copyright 2026 Bieber Kieu. Bieber Forge is an independent project and is not affiliated with Anthropic, OpenAI or Google.
