<div align="center">

# Bieber Forge

**A Claude Code plugin that prepares a project before the first line of code.**
It interviews you until the goal is clear, then writes the instructions, skills and hooks an agent needs to do good work.

[![CI](https://img.shields.io/github/actions/workflow/status/kieutrongthien/bieber-forge/ci.yml?branch=main&style=flat-square&label=ci)](https://github.com/kieutrongthien/bieber-forge/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-5B6CFF?style=flat-square)](LICENSE)
[![Status: early](https://img.shields.io/badge/status-early-22D3EE?style=flat-square)](#status)
[![Node.js 22+](https://img.shields.io/badge/node-22%2B-3B46C4?style=flat-square)](#requirements)

[How it works](docs/how-it-works.md) · [Customizing](docs/customizing.md) · [Design](docs/design.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

</div>

---

## Why

A coding agent can write a feature in minutes. What it cannot do is guess what the product is for, which mistake would be expensive, or that its own work is broken. Projects that skip this step get code that works in parts and never fits together.

Bieber Forge does that step with you, once, at the start:

- **Goal first.** No instructions or hooks are written while a question is open or the brief is not confirmed.
- **Checks over prose.** A rule that a machine can enforce becomes a hook, a permission rule or a test. Only the rest is written down.
- **Small on purpose.** A short `AGENTS.md`, few skills, at most two kinds of hook. Every item needs a reason from your project.
- **Careful in shared repositories.** Your team's instruction and settings files are edited, not replaced, and you see the change first. A personal mode hides the whole setup from git.

## Requirements

- [Claude Code](https://code.claude.com/docs) and git
- Node.js 22 or later, also for teammates who use the generated hooks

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

The text after the command is optional. The interview runs in the language you write in, and generated files are in English unless you ask otherwise.

## Commands

| Command | Use it | What it does |
| --- | --- | --- |
| `/bieber-forge:init` | Once per project | Scans, installs companion plugins, interviews you, then writes and tests the setup |
| `/bieber-forge:learn` | When the agent makes a mistake it should never repeat | Finds the cause and turns it into the strongest guard that fits |
| `/bieber-forge:doctor` | Now and then, and after a model upgrade | Finds dead references, files the agent never sees, missing checks and readable secrets |

They run only when you type them, so the plugin adds about 170 tokens to a normal session. The plugin also brings one agent, `bieber-forge:reviewer`, which reviews large or risky changes against the brief and looks for patchwork.

## What `init` does

```mermaid
flowchart LR
  A[Scan<br/>read only] --> B[Ground rules:<br/>shared or personal,<br/>git, plugins]
  B --> C[Interview]
  C -- open questions --> C
  C -- brief confirmed --> D[Propose<br/>the setup]
  D -- approved --> E[Write files<br/>and hooks]
  E --> F[Prove it:<br/>break something,<br/>see the hook fire]
  F -- new project --> G[Build the<br/>first version]
```

It asks for your approval before it installs plugins, when the brief is complete, before it writes the setup, and before it builds a first version. You can stop during the interview and run the command again later. It continues with the open questions.

## What you get

| File | Purpose |
| --- | --- |
| `docs/project-brief.md` | Goal, users, success checks, scope, domain rules, risks, unknowns |
| `AGENTS.md`, `CLAUDE.md` | What every session needs, and how much process each size of task gets |
| `.claude/skills/` | Only procedures of your own that come back, such as a release |
| `.claude/rules/` | Rules that load only for one part of the code, for example payments |
| `.claude/settings.json` | Permission rules and hooks |
| `.claude/hooks/`, `.claude/forge.json` | The hook scripts and the commands they run |

A personal setup uses `CLAUDE.local.md`, `.claude/settings.local.json` and `.claude/forge.local.json` instead.

The hooks are copied into the project, so they keep working for people who do not have this plugin. [How it works](docs/how-it-works.md) explains each of them.

## Companion plugins

`init` offers the plugins listed in [companions.json](companions.json) and installs only those you approve.

| Plugin | Role | Default |
| --- | --- | --- |
| [Superpowers](https://github.com/obra/superpowers) | Process for planning, testing and review | Used for large or risky tasks |
| [Ponytail](https://github.com/DietrichGebert/ponytail) | Keeps changes small | On |
| [Caveman](https://github.com/JuliusBrussee/caveman) | Shortens replies | Installed, off until you call it |

Language servers, Playwright and other plugins are suggested when they fit the technology of the project.

> [!NOTE]
> Companion plugins are code by other people. They run on your machine and follow the releases of their authors.

## Status

Version 0.1 is early. The scripts and hooks have automated tests. The interview is a set of instructions for the model, so its quality shows only in real projects. Expect its wording and the generated files to change.

Known limits:

- The interview has not been used in a real project yet.
- The automated tests run on Linux. macOS and Windows are covered by the CI matrix, which has not run yet.
- Permission rules match the text of a command. They stop slips, not a determined workaround. Protect `main` on the server.
- The check hook is only as good as the check command of the project, and it works only in Claude Code. For people with other tools, CI is the guard.

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems as described in [SECURITY.md](SECURITY.md).

## License

[Apache License 2.0](LICENSE), copyright 2026 Bieber Kieu. Bieber Forge is an independent project and is not affiliated with Anthropic or with the authors of the companion plugins.
