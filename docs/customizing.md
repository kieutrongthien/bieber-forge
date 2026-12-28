# Customizing

Fork or clone the repository, change these files, and install from your copy.

| To change | Edit |
| --- | --- |
| Your defaults for every project: commits, language, branches | [skills/init/house-rules.md](../skills/init/house-rules.md) |
| What the interview must cover | [skills/init/references/interview.md](../skills/init/references/interview.md) |
| How facts are divided between hooks, instructions and skills | [skills/init/references/setup.md](../skills/init/references/setup.md) |
| How work is sized, built and proven | [skills/work/SKILL.md](../skills/work/SKILL.md) and its [references](../skills/work/references/) |
| How a release or a rollback goes | [skills/release/SKILL.md](../skills/release/SKILL.md). For one project, a release skill in its `.claude/skills/` wins |
| Which plugins are reported as competing | `PROCESS_PLUGINS` in [scripts/audit.mjs](../scripts/audit.mjs) |
| The generated files | [templates/files/](../templates/files/) |
| The rules that every session gets | [hooks/rules.md](../hooks/rules.md) |
| What the second look reports | [hooks/second-look.mjs](../hooks/second-look.mjs) |
| The hooks that `init` puts into a project | [templates/hooks/](../templates/hooks/) |
| What the reviewer looks for | [agents/reviewer.md](../agents/reviewer.md) |

## Without a fork

Most changes belong in the project, not in the plugin. `AGENTS.md` and the project brief win over the skill `work`:

- Other risk areas or sizes: the section "Process by task size" in `AGENTS.md`
- Another home for work files: name the folder in `AGENTS.md`
- No rules or no second look in one project: `"rules": false` or `"secondLook": false` in `.claude/forge.json`, or in `.claude/forge.local.json` for you alone. On one machine: the environment variable `BIEBER_FORGE=off`
- No automatic start of `work`: write "Use `bieber-forge:work` only when I ask for it" into `AGENTS.md`

## Token budget

`npm test` fails when the skills grow past the limits in [design.md](design.md#token-budget). A longer text needs an eval that shows what it buys.

## After a change

```sh
npm run check
```

Then raise `version` in `.claude-plugin/plugin.json`, so that installed copies update.
