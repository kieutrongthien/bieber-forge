<div align="center">

# Bieber Forge

**One Claude Code plugin for the whole life of a software project.**
It interviews you until the goal is clear, builds from checks you agreed on, proves that the result runs, and helps you release it.

[![CI](https://img.shields.io/github/actions/workflow/status/kieutrongthien/bieber-forge/ci.yml?branch=main&style=flat-square&label=ci)](https://github.com/kieutrongthien/bieber-forge/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-5B6CFF?style=flat-square)](LICENSE)
[![Status: early](https://img.shields.io/badge/status-early-22D3EE?style=flat-square)](#status)
[![Node.js 22+](https://img.shields.io/badge/node-22%2B-3B46C4?style=flat-square)](#requirements)

[How it works](docs/how-it-works.md) · [Customizing](docs/customizing.md) · [Design](docs/design.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

</div>

---

## Why

A coding agent can write a feature in minutes. What it cannot do is guess what the product is for, which mistake would be expensive, or that its own work is broken. Projects that skip this step get code that works in parts and never fits together.

Bieber Forge does that step with you at the start, and keeps the work honest afterwards:

- **Goal first.** No instructions or hooks are written while a question is open or the brief is not confirmed.
- **Checks before code, proof after it.** Each piece of work starts with a few acceptance checks and ends with somebody having seen them work.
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

From a local clone, replace the first argument with its path:

```sh
claude plugin marketplace add ~/Projects/bieber-forge
```

## Quick start

Open Claude Code in an empty folder, or in a project you just joined:

```text
/bieber-forge:init An online booking tool for small hair salons
```

Then ask for features and fixes as usual. The text after the command is optional. The interview runs in the language you write in, and generated files are in English unless you ask otherwise.

## Commands

| Command | Use it | What it does |
| --- | --- | --- |
| `/bieber-forge:init` | Once per project | Scans, interviews you, then writes and tests the setup |
| `/bieber-forge:work` | For features, bugs, refactors and unfinished work. Starts by itself, or type it | Sizes the task, agrees on checks, builds in slices, proves the result |
| `/bieber-forge:release` | To release, or when production is broken | Prepares the way back first, releases step by step, or stops the harm |
| `/bieber-forge:learn` | When the agent makes a mistake it should never repeat | Finds the cause and turns it into the strongest guard that fits |
| `/bieber-forge:doctor` | Now and then, and after a model upgrade | Finds dead references, files the agent never sees, missing checks, competing plugins and readable secrets |

Only `work` can start by itself. The others run when you type them. Without any command, the [rules of every session](docs/how-it-works.md#the-rules-of-every-session) work in every project. The plugin also brings one agent, `bieber-forge:reviewer`, which reviews large or risky changes once, without having seen how they were made.

## How work gets done

| Size | Example | What happens |
| --- | --- | --- |
| Small | A typo, a clear one-file fix that no other code calls | Change, check, done |
| Medium | A feature or bug in one part | Two to five acceptance checks in the chat, build, use the result like its user does |
| Large or risky | Several parts, a vague request, money, login, personal data | One file in `docs/work/` with checks, decisions and slices. You approve it. Build slice by slice, prove, one independent review |

The file in `docs/work/` also lets a later session continue without your explaining it again. The reasons for this method, with sources, are in [docs/design.md](docs/design.md).

## What `init` does

```mermaid
flowchart LR
  A[Scan<br/>read only] --> B[Ground rules:<br/>shared or personal,<br/>git]
  B --> C[Interview]
  C -- open questions --> C
  C -- brief confirmed --> D[Propose<br/>the setup]
  D -- approved --> E[Write files<br/>and hooks]
  E --> F[Prove it:<br/>break something,<br/>see the hook fire]
  F -- new project --> G[Build the<br/>first version]
```

It asks for your approval when the brief is complete, before it writes the setup, and before it builds a first version. You can stop during the interview and run the command again later. It continues with the open questions.

## What you get

| File | Purpose |
| --- | --- |
| `docs/project-brief.md` | Goal, users, success checks, scope, domain rules, risks, unknowns |
| `AGENTS.md`, `CLAUDE.md` | What every session needs, and how much process each size of task gets |
| `docs/work/` | One file for each large piece of work while it is open. Comes with the first large task |
| `.claude/skills/` | Only procedures of your own that come back, such as a release |
| `.claude/rules/` | Rules that load only for one part of the code, for example payments |
| `.claude/settings.json` | Permission rules and hooks |
| `.claude/hooks/`, `.claude/forge.json` | The hook scripts and the commands they run |

A personal setup uses `CLAUDE.local.md`, `.claude/settings.local.json`, `.claude/forge.local.json` and `.claude/work/` instead.

The hooks are copied into the project, so they keep working for people who do not have this plugin. [How it works](docs/how-it-works.md) explains each of them.

## Other plugins

Bieber Forge installs and needs no other plugin. Plugins with a process or a writing style of their own, such as Superpowers, Ponytail or Caveman, make the agent follow two systems at once. `init` and `doctor` point them out and show how to switch them off for one project. Plugins that connect a tool, such as Figma, are no problem.

## Status

Version 0.3 is early. The scripts and hooks have automated tests. The skills are instructions for the model, so they are measured with [evals](docs/design.md#what-the-evals-show). Expect wording and generated files to change.

On 34 small tasks that it was not designed on, all with Haiku 5.5:

| | Mean score | Perfect runs |
| --- | --- | --- |
| Bieber Forge | 91.2% | 45 of 68 |
| No plugin | 89.2% | 31 of 52 |
| Superpowers 7.1.0 | 86.2% | 29 of 60 |

The lead over Superpowers is larger than the noise. The lead over no plugin is not. Sonnet without any plugin passed every check on the 16 tasks it was given: where a mistake is expensive, a larger model helps more than a plugin.

Known limits:

- The interview, `work` and `release` have not been used in a real project yet.
- It has not been compared on Sonnet or Opus, or on work that takes several sessions.
- Permission rules match the text of a command. They stop slips, not a determined workaround. Protect `main` on the server.
- The check hook is only as good as the check command of the project, and it works only in Claude Code. For people with other tools, CI is the guard.

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems as described in [SECURITY.md](SECURITY.md).

## License

[Apache License 2.0](LICENSE), copyright 2026 Bieber Kieu. Bieber Forge is an independent project and is not affiliated with Anthropic.
