# Customizing

Fork or clone the repository, change these files, and install from your copy.

| To change | Edit |
| --- | --- |
| Which plugins `init` offers | [companions.json](../companions.json) |
| Your defaults for every project: commits, language, branches | [skills/init/house-rules.md](../skills/init/house-rules.md) |
| What the interview must cover | [skills/init/references/interview.md](../skills/init/references/interview.md) |
| How facts are divided between hooks, instructions and skills | [skills/init/references/setup.md](../skills/init/references/setup.md) |
| The generated files | [templates/files/](../templates/files/) |
| The hooks | [templates/hooks/](../templates/hooks/) |
| What the reviewer looks for | [agents/reviewer.md](../agents/reviewer.md) |

## Adding a companion plugin

Add an entry to `plugins` in `companions.json`:

```json
{
  "id": "plugin-name@marketplace-name",
  "group": "optional",
  "what": "One sentence on what it does.",
  "alwaysOn": "What it adds to every session.",
  "advice": "When to install it, and what it overlaps with."
}
```

| Field | Meaning |
| --- | --- |
| `group` | `core` is always offered. `stack` is offered when the project uses one of `stacks`. `optional` needs a reason from the project |
| `stacks` | For `stack` entries, for example `["typescript"]`. `detectStacks` in [scripts/scan.mjs](../scripts/scan.mjs) has the names |
| `needs` | A program that must be on the PATH, such as a language server |
| `requires` | Something the project itself needs first, such as a package |
| `modeEnv`, `modes` | The environment variable that sets the starting mode, and its values |

If the marketplace is new, add it under `marketplaces` with its GitHub `owner/repo`. The installer refuses anything that is not in this file.

## After a change

```sh
npm run check
```

Then raise `version` in `.claude-plugin/plugin.json`, so that installed copies update.
