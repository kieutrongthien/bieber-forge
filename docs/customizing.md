# Customizing

Fork or clone the repository, change these files, and install from your copy.

| To change | Edit |
| --- | --- |
| Your defaults for every project: commits, language, branches | [skills/init/house-rules.md](../skills/init/house-rules.md) |
| What the interview must cover | [skills/init/references/interview.md](../skills/init/references/interview.md) |
| How facts are divided between hooks, instructions and skills | [skills/init/references/setup.md](../skills/init/references/setup.md) |
| Architecture (SOLID/DRY/patterns), anti-AI-slop UI craft, and roadmapping | [skills/design/SKILL.md](../skills/design/SKILL.md) and its [references](../skills/design/references/) |
| How work is sized, built, crafted, and proven | [skills/work/SKILL.md](../skills/work/SKILL.md) and its [references](../skills/work/references/) |
| What counts as open work, and what the gate stops | [templates/hooks/forge-work.mjs](../templates/hooks/forge-work.mjs), [forge-status.mjs](../templates/hooks/forge-status.mjs) and [forge-gate.mjs](../templates/hooks/forge-gate.mjs) |
| Cross-session and cross-tool handoff baton | [skills/handoff/SKILL.md](../skills/handoff/SKILL.md) and [templates/hooks/forge-handoff.mjs](../templates/hooks/forge-handoff.mjs) |
| Hidden PO holdouts & blind verification runner | [skills/holdout/SKILL.md](../skills/holdout/SKILL.md), [templates/hooks/forge-holdout.mjs](../templates/hooks/forge-holdout.mjs), and [scripts/holdout-admin.mjs](../scripts/holdout-admin.mjs) |
| Deterministic architecture, security, test integrity & UI gates | `"arch"`, `"guard"`, `"testIntegrity"`, `"ui"` in `.claude/forge.json` and [templates/hooks/](../templates/hooks/) |
| Fresh-context Ralph Loop, tri-runtime failover, tiering, repo maps & demo bundles | [scripts/factory-loop.mjs](../scripts/factory-loop.mjs), [scripts/dag-lib.mjs](../scripts/dag-lib.mjs), [scripts/runner-adapters.mjs](../scripts/runner-adapters.mjs), [scripts/forge-map.mjs](../scripts/forge-map.mjs), [scripts/trace-matrix.mjs](../scripts/trace-matrix.mjs), [scripts/worktree-lib.mjs](../scripts/worktree-lib.mjs), and [scripts/loop-report.mjs](../scripts/loop-report.mjs) |
| How a release or a rollback goes | [skills/release/SKILL.md](../skills/release/SKILL.md). For one project, a release skill in its `.claude/skills/` wins |
| Which plugins are reported as competing | `PROCESS_PLUGINS` in [scripts/audit.mjs](../scripts/audit.mjs) |
| The generated files | [templates/files/](../templates/files/) |
| The rules that every session gets | [hooks/rules.md](../hooks/rules.md) |
| The hooks that `init` puts into a project | [templates/hooks/](../templates/hooks/) |
| What the reviewer looks for | [agents/reviewer.md](../agents/reviewer.md) |

## Without a fork

Most changes belong in the project, not in the plugin. `AGENTS.md` and the project brief win over the skill `work`:

- Other risk areas or sizes: the section "Process by task size" in `AGENTS.md`
- Another home for unfinished and finished work: `"docs": { "work": "plans/open", "archive": "plans/done" }` in `.claude/forge.json`, and the same folders in `AGENTS.md`
- The gate that git runs: off with `apply.mjs --gate off`. Files where each change needs a person's yes: `apply.mjs --red "src/payments/**"`, or `"redZone"` in `.claude/forge.json`. Made-up keys in tests: `forge-guard-ignore` on the line, or `"guard": { "allowPaths": [...] }`
- The gate in CI, after the step that installs the project: `node .claude/hooks/forge-gate.mjs --ci`. On GitHub the checkout needs `fetch-depth: 0`
- The hooks in Codex and Antigravity too: `apply.mjs --host codex --host antigravity`, out again with `--host none`
- What the project has to have: `apply.mjs --level trial|product|production`, and `--decline "<point>=<reason>"`. Pushes to the main branch: `--protect-branch main` makes Claude Code ask. A rule in `permissions.deny` refuses them altogether
- A main branch with another name: `"mainBranch": "production"` in `.claude/forge.json`
- No rules at the start of a session: `"rules": false` in `.claude/forge.json`, or in `.claude/forge.local.json` for you alone. On one machine: the environment variable `BIEBER_FORGE=off`
- No automatic handoff digest or `PreCompact` snapshot: `"handoff": false` in `.claude/forge.json` (or `apply.mjs --handoff off`)
- Hidden holdout storage: external `~/.bieber-forge/holdouts/<project-id>/` by default (override root with `BIEBER_FORGE_HOLDOUT_HOME`), team-shared repo mode via `apply.mjs --holdout-dir .forge-holdouts`, or disable via `"holdout": false` (`apply.mjs --holdout off`)
- `PreToolUse` security guard: enabled by default; disable with `"guard": false` (`apply.mjs --guard off`) or allow synthetic fixture files, and env files the agent may read, via `"guard": { "allowPaths": ["tests/fixtures/**", ".env.test.local"] }`
- Anti-reward-hacking test integrity: active in `factory-loop.mjs` by default; pass `--mutate` (or `"testIntegrity": { "mutate": true, "maxMutants": 6, "minKillRate": 0.5 }`) for diff-scoped mutation probing, or `"testIntegrity": false` to disable
- Mechanical UI craft gate: add `"ui": { "tokenFiles": ["src/styles/tokens.css"], "pages": "node scripts/pages.mjs", "command": "npx playwright test" }` to `.claude/forge.json`, or run `apply.mjs --ui <file.json>`
- Pages that the gate opens (`ui.pages`): a script of your project that starts the app with sample data on a free port, prints one address per line, and keeps running. The gate stops it. For a page behind a sign-in, add a space and the cookie after the address: `http://127.0.0.1:4000/ session=abc`. Use sample data only: the gate opens links, and screenshots stay in `.forge-look/`
- Autonomous Ralph Loop: `node scripts/factory-loop.mjs --dir <project> --milestone M1 --parallel 2 --runner claude --fallback codex,gemini --model-small haiku --model sonnet --model-large opus --escalate-model opus --reviewer-runner codex --max-slices 5 --max-retries 2 --max-usd 10 --max-tokens 2000000` (`--dry-run` previews parallel waves; `--no-context-map` disables blast-radius map injection; `--allow-no-check` opts in to running without a check command; `--allow-meta-edits` permits modifying harness/check scripts; `--allow-tool "Bash(node src/cli.js *)"`, repeatable, lets Claude Code workers run more than the check, for example to try what they built. A wide rule such as `Bash(node *)` lets a worker run any code; `node scripts/forge-map.mjs --dir <project>` prints a standalone repo map; `node scripts/trace-matrix.mjs --dir <project> --milestone M1 --write` writes a PO Milestone Demo Bundle; `node scripts/loop-report.mjs --dir <project> --all` summarizes First-Pass Yield, escalations, token usage, and per-`runtime:model` spend)
- Gemini CLI / Antigravity `GEMINI.md` sync (shared mode): `node scripts/apply.mjs --dir <project> --gemini` creates or idempotently appends `@AGENTS.md` to `GEMINI.md` without removing existing content
- Architecture fitness rules: add `"arch": { "maxFileLines": 400, "noCycles": true, "layers": [{ "from": "src/domain/**", "forbid": ["src/infra/**"] }] }` to `.claude/forge.json`
- No automatic start of `work`: write "Use `bieber-forge:work` only when I ask for it" into `AGENTS.md`

## Token budget

`npm test` fails when the skills grow past the limits in [design.md](design.md#token-budget). A longer text needs an eval that shows what it buys.

## After a change

```sh
npm run check
```

Then raise `version` in `.claude-plugin/plugin.json`, so that installed copies update.
