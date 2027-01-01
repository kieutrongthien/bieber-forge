<div align="center">

<img src="assets/logo.svg" width="128" height="128" alt="">

# Bieber Forge

**Keeps a software project clear, from the first request to the handover.**
Whoever opens it, a person or any AI tool, finds the same facts, sees what is unfinished, and does what was asked.

[![CI](https://img.shields.io/github/actions/workflow/status/kieutrongthien/bieber-forge/ci.yml?branch=main&style=flat-square&label=ci)](https://github.com/kieutrongthien/bieber-forge/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-5B6CFF?style=flat-square)](LICENSE)
[![Version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fkieutrongthien%2Fbieber-forge%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&style=flat-square&color=3A72D0)](CHANGELOG.md)
[![Node.js 22+](https://img.shields.io/badge/node-22%2B-3B46C4?style=flat-square)](#install)

[How it works](docs/how-it-works.md) · [Customizing](docs/customizing.md) · [Design](docs/design.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

</div>

---

A coding agent writes a feature in minutes. It cannot guess what the product is for, which mistake would be expensive, or that its own work is broken. With two or three AI tools on one project it gets worse: each has its own memory, so a request shifts its meaning from session to session, and small bugs pile up.

Bieber Forge puts what matters into the repository, where every tool and every person finds it, and lets git stop the worst mistakes.

- **One place for open work.** What was asked, what is done and what comes next stands in `docs/work/`. One command shows it in any tool.
- **One gate for everybody.** Git stops secrets, weakened tests and broken pushes, whether Claude Code, Codex, Antigravity or a person made them.
- **Checks before code, proof after it.** Work starts with a few acceptance checks and ends when somebody has seen them work.
- **Documents that stay true.** Old plans move to an archive. Dead links and commands that no longer exist are found.
- **As much process as the risk needs.** A typo is just fixed. A change to payments waits for your yes.
- **Small.** It needs no other plugin and adds under 600 tokens to a session.

## Install

You need git, Node.js 22 or later on the `PATH`, and [Claude Code](https://code.claude.com/docs).

```sh
claude plugin marketplace add kieutrongthien/bieber-forge
claude plugin install bieber-forge@bieber-forge
```

<details>
<summary>Update from 0.8 or earlier</summary>

```sh
claude plugin marketplace update bieber-forge
claude plugin update bieber-forge@bieber-forge
```

Restart Claude Code. Projects that are set up already keep their copy of the hooks. Run `/bieber-forge:doctor` in each of them: it shows what is new, such as the gate in git, and changes it after your yes. [CHANGELOG.md](CHANGELOG.md) lists what is different.

</details>

<details>
<summary>Install it in Codex or Antigravity too</summary>

You do not need this to work on one project with several tools, see [Several AI tools on one project](#several-ai-tools-on-one-project). It adds the skills and the rules of every session to these tools:

```sh
codex plugin marketplace add kieutrongthien/bieber-forge
agy plugin install https://github.com/kieutrongthien/bieber-forge
```

</details>

## Start

Open Claude Code in your project and type:

```text
/bieber-forge:init
```

- **The project has code already:** it reads the code, the documents and the history, then makes one proposal with at most four questions. After your yes it puts old plans in order, writes a short `AGENTS.md`, and connects the command that checks your project. It writes nothing before that.
- **The project is new:** it asks until the goal is clear and writes it down. Say what you want to build: `/bieber-forge:init An online booking tool for small hair salons`. For an existing project, `/bieber-forge:init full` does the same.

Then ask for features and fixes as usual, in your own language.

## Commands

| Command | When | What you get |
| --- | --- | --- |
| `/bieber-forge:init` | Once per project | The setup above |
| `/bieber-forge:work` | For a feature, a bug or a refactoring. It also starts by itself | Acceptance checks, the change, and proof that it runs |
| `/bieber-forge:handoff` | Before you stop, or switch the tool or the account | The next step, written where the next session finds it. `handoff status` shows all open work |
| `/bieber-forge:handoff client` | When a client or a new developer takes over | One page: what runs, what was accepted, who owns which account, what nobody proved |
| `/bieber-forge:doctor` | Now and then, and after an update | What is broken or out of date in documents, plans and setup, repaired after your yes |
| `/bieber-forge:release` | To release, or when production is broken | A check of what production needs, a tested way back, and your decision to go |
| `/bieber-forge:learn` | When the agent repeats a mistake | A test, a hook or a rule that stops it next time |
| `/bieber-forge:design` | For a new product or a large part | Architecture, a look with a prototype you can open, and a roadmap |
| `/bieber-forge:holdout` | Before the agent works on its own for long | Hidden tests that it cannot fit its code to |

Only `work` can start by itself. The others run when you type them.

## Several AI tools on one project

Set the project up once from Claude Code. The documents, the status and the gate then work for every tool, and for people who do not have this plugin.

**Where are we?** `node .claude/hooks/forge-status.mjs` answers in any tool and in a plain terminal. Nobody has to keep it up to date, it is read from the work files and git:

```text
Open work:
- docs/work/refunds.md: Refunds for cancelled bookings (open, 2 of 3 checks seen, branch feat/refunds)
  Next: Write the retry in src/refund.js, then see check 3 in the test shop
Only with a person's yes: changes to src/payments/** (the whole list), and weaker tests
Git: feat/refunds at e8ce9fe feat: refund on cancel, 1 uncommitted: src/refund.js
Check: no run seen yet
```

**What is stopped?** The gate runs from the git hooks of your clone:

```text
bieber-forge: the commit was stopped.
- [secret] src/pay.js:1 holds an Anthropic API key. Take it out and read it from the environment. [...]
```

| Moment | Stopped | Named, not stopped |
| --- | --- | --- |
| Commit | Secrets. Deleted or weakened tests, and changes to files you marked as red zone, until a person approves | Files outside the agreed work, files another session works on, large changes nobody wrote down |
| Push | Secrets in the new commits, and a failing check of your project | |
| CI, if you add the step | All of it again, also what `--no-verify` let through | The red zone, for the reviewer |

**Hooks while the agent works.** They run in Claude Code after `init`. If you also use Codex or Antigravity, tell `init` so, and it connects them too:

| | Claude Code | Codex | Antigravity |
| --- | --- | --- | --- |
| Keeps secrets and `.env` files safe | Yes | Yes | Yes |
| Runs your check before the agent stops | Yes | Yes | Yes |
| Asks before a change in the red zone | Yes | At the commit | Yes |
| Shows open work at the start | Yes | Yes | Yes |

Codex wants you to approve the hooks once with `/hooks`. [How it works](docs/how-it-works.md#codex-and-antigravity) has the details.

## How work gets done

| Size | Example | What happens |
| --- | --- | --- |
| Small | A typo, a clear fix that no other code calls | Change, check, done |
| Medium | A feature or a bug in one part | Two to five acceptance checks in the chat, build, then use the result like its user does |
| Large or risky | Several parts, a vague request, money, login, personal data | A file in `docs/work/` that you approve first. Built piece by piece, proven, and read once by an independent reviewer |

If a wish changes later, the brief notes it, and `forge-status` names the open work that still follows the old one.

For a long roadmap, `scripts/factory-loop.mjs` can build one approved slice after another, each in a fresh session, and stops for your demo. It is the least proven part, see [Status](#status) and [how it works](docs/how-it-works.md#autonomous-fresh-context-ralph-loop-scriptsfactory-loopmjs).

## What lands in your project

| Path | What it is |
| --- | --- |
| `AGENTS.md`, `CLAUDE.md` | The short entry for every tool: commands, rules, where things are |
| `docs/work/`, `docs/archive/` | Open work, one file each. Finished work moves to the archive |
| `docs/project-brief.md` | Goal, users, requirements, limits. Only after an interview |
| `docs/architecture.md`, `docs/design-system.md`, `docs/roadmap.md` | Only after `design` |
| `.claude/forge.json`, `.claude/settings.json`, `.claude/hooks/` | Settings and hooks. They are copies, so they work without this plugin |
| `.codex/`, `.agents/` | Only if you use these tools |
| The git hooks of your clone | The gate, beside hooks that are there already |

Files of your team are edited, not replaced, and you see the change first. A personal setup keeps everything out of git.

You can also agree on a level, `trial`, `product` or `production`. `doctor` then names what a project of that size still lacks, such as CI, a changelog, or a written way back.

## Make it yours

[Customizing](docs/customizing.md) lists every switch: the red zone, other folders for plans, no gate, no rules at the start, or a fork with your own defaults.

Plugins with a process or a writing style of their own, such as Superpowers, Ponytail or Caveman, make the agent follow two systems at once. `init` and `doctor` point them out and show how to switch them off for one project. Plugins that connect a tool, such as Figma, are no problem.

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
