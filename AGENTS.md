# Bieber Forge

A Claude Code plugin that keeps a software project clear from the first request to the handover, for people and for every AI tool that works on it. It needs no other plugin. The repository is the plugin and its own marketplace. Usage: [README.md](README.md).

## Commands

| Command | Does |
| --- | --- |
| `npm test` | All tests |
| `npm run validate` | Checks the manifest and the skills |
| `npm run check` | Both |
| `claude plugin eval . --scaffold --allow-tools Write Edit Bash --max-cost-usd 20` | Measures the skills against plain Claude Code. Costs real usage: ask first |
| `claude --plugin-dir .` | A session with the working copy loaded |

## Rules agents often break

- Scripts and hooks: Node.js 22, no dependencies, and they must work on Linux, macOS and Windows.
- `templates/hooks/` is copied into other projects and runs there without this plugin. Nothing in it may import from `scripts/`. Other projects get a change when `apply.mjs` runs there again.
- The check hook never skips in silence. Every path that does not run the check either had nothing to check or tells the user.
- `${CLAUDE_PLUGIN_ROOT}` is replaced only inside a `SKILL.md`. Reference files write `<plugin>` instead.
- `hooks/` runs in every session of every project: no output beyond the rules, exit code 0 whatever happens, and nothing written into the project. The benchmark measured the wording of `hooks/rules.md`. Do not reword it without measuring again.
- Only `work` may start by itself. Every other skill keeps `disable-model-invocation: true`. `tests/budget.test.mjs` holds the token limits: shorten the text, do not raise the limit.
- No dependency on another plugin, and no skill that tells the user to install one.
- `scripts/apply.mjs` merges and never removes what a project already has. The one exception is `--drop-env-rules`, which a person asks for. `scripts/scan.mjs` and `scripts/audit.mjs` only read, and print names of keys but never values from env or config files.
- A new rule in a skill or template needs a mistake that really happened, or a source. Prefer a check in `scripts/audit.mjs` over a sentence.
- No `CLAUDE.md` in this folder: `claude plugin validate` warns about one, and Claude Code reads this file without it.
- Everything in this repository is in English. Skills tell the agent to answer in the user's language.

## Read when needed

| Before you change | Read |
| --- | --- |
| A stage, a hook or an audit code | [docs/how-it-works.md](docs/how-it-works.md), and update it in the same change |
| The wording of `work`, a limit, a default or a principle | [docs/design.md](docs/design.md) |
| Something users are told to change themselves | [docs/customizing.md](docs/customizing.md) |
| The logo, an icon or their colours | [docs/brand.md](docs/brand.md) |
| What to improve next, and how a change is judged | [docs/improvement-plan.md](docs/improvement-plan.md) |

Unfinished work is in `docs/work/`, and only there. `docs/archive/` is history: skip it unless your task is about it.

## Done means

- `npm run check` passes, seen in this session. Changed script behavior has a test.
- A change to the wording of `work` or `reviewer` was measured with the evals it concerns, or you say that it was not.
- `CHANGELOG.md` has a line under `Unreleased` if users will notice the change.
- The version in `.claude-plugin/plugin.json` goes up when users should receive the change.

## Commits

- Conventional Commits in English. No `Co-Authored-By` or "Generated with" lines.
- Do not push to or merge into `main`.
