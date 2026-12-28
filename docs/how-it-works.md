# How it works

| Phase of a project | Part of the plugin |
| --- | --- |
| Idea, requirements, technology, setup | `init` |
| Design, building, testing, debugging, refactoring, review | `work` and the agent `reviewer` |
| Release, rollback, incidents | `release` |
| Upkeep of the rules and the setup | `learn` and `doctor` |
| Every session, without `init` | The rules at the start and the second look at the end |
| All the time in a project that `init` prepared | The check hook, the format hook and the permission rules |

## The rules and the second look

These two hooks belong to the plugin. They work in every project, also where nobody ran `init`.

**The rules** ([hooks/rules.md](../hooks/rules.md)) are put into the session when it starts and again after its context was compacted. A skill has to be chosen by the model, and small models rarely do. This text is simply there.

**The second look** runs when the agent wants to stop. It compares the project with the start of the session and sends the agent back once, only if it finds one of these facts:

| Fact | Example |
| --- | --- |
| Files that use what was changed, and were not changed | `src/parse.js` is also used by `src/stock.js` |
| A shared function that the change avoids instead of correcting | A call of `num()` was replaced, `src/stock.js` still calls it |
| A name that is gone from the changed code and still stands elsewhere, also in templates and SQL | `phone` in `templates/customer.html` |
| New behavior without a test | |

It finds them by searching text, so it can point at a file that turns out to be fine. It is silent for a typo, for documents, for work that was open before the session, outside git, and when something goes wrong. It never speaks twice in a row or twice about the same state. [Customizing](customizing.md#without-a-fork) says how to switch both off.

## Stages of `init`

| Stage | Reads or writes | Ends when |
| --- | --- | --- |
| 1. Look | Reads the project with `scripts/scan.mjs`, then the code | The agent can describe the project, or knows that it is empty |
| 2. Ground rules | Shared or personal, `git init`, competing plugins | The setup is hidden from git if it is personal, and you decided about plugins that bring a second process |
| 3. Look around | New projects only: a few web searches | |
| 4. Interview | Writes the project brief only | No `[OPEN]` is left and you confirmed the brief |
| 5. Propose | Nothing | You approved the list of files, rules, hooks and skills |
| 6. Write and wire | Instruction files, settings and hooks, through `scripts/apply.mjs` | |
| 7. Prove | Breaks something on purpose and restores it | The audit has no errors in the files `init` wrote, and the hook has fired |
| 8. First version | New projects, if you want it: the smallest version that runs, with its check | The check passes and is wired |
| 9. Hand over | Nothing | You know what is enforced, what is only written down and what is unknown |

The brief is saved after each round of questions. If a session ends early, the next `init` finds the open points and continues there. On a finished setup, `init` offers to repair or change it and does not start over.

## Stages of `work`

| Stage | What happens |
| --- | --- |
| 1. Size | The agent first finds every caller of the code it will change. Small (one or two files, nothing else calls the code, no risk area): the change is made and checked. A refactor or code that other code calls is at least medium. Medium and large go on |
| 2. Checks | Two to five acceptance checks, at least one of them a failure. Large work: written to the work file, and you approve it |
| 3. Slices | One usable path after the other, each with the project's check green |
| 4. Proof | The agent uses the result as its user would, goes through the checks and tries to break it |
| 5. Review | Large work only: the reviewer, once, without the opinion of the agent that wrote the code |
| 6. Report | Each check with what was seen, assumptions, what is missing |

The skill opens a reference only when the task calls for it, also for small work: `contract` for large or unfinished work, `debug` for something broken, `existing-code` for refactors and code without tests, `risk` for money, login, data and outside input, `interface` for screens.

If you say that you cannot answer, or that the agent should go on, that counts as your approval of the plan. It then writes down what it decided. It does not count for actions that cannot be undone.

## The work file

`docs/work/<name>.md` holds the reason, the acceptance checks, decisions, slices and the next step of one large piece of work. It replaces a separate spec, plan and task list. A check is ticked only after it was seen to work. A new session reads the file and runs the project's check before it trusts the ticks. When the work is done, lasting decisions move to the brief and the file can go.

## `release`

It follows the release procedure of the project if there is one. Before anything leaves your machine it shows the steps, the way back and how success will be visible, and waits for your yes. When production is broken, it stops the harm first and looks for the cause afterwards. Only you can start it.

## New and existing projects

A **new** project has no code, so there is nothing to check yet. The check hook is installed anyway. `init` offers to build a first version with its check command. If you do that later yourself, the hook asks the agent for a check command as soon as code exists, once.

An **existing** project is read before the first question. The interview then covers your task in it, known failures, code that looks wrong on purpose, and three zones:

| Zone | Typical code | The agent |
| --- | --- | --- |
| Green | Tested, isolated | Works freely |
| Yellow | Mixed quality | Writes tests for today's behavior before a change |
| Red | Login, permissions, money, personal data, migrations | Is stopped by a permission rule and needs your approval for each edit |

## Shared and personal mode

| | Shared | Personal |
| --- | --- | --- |
| For | Your own repository, or a team that agreed | A repository that belongs to someone else |
| Instructions | `AGENTS.md`, `CLAUDE.md` | `CLAUDE.local.md` |
| Settings | `.claude/settings.json`, `.claude/forge.json` | `.claude/settings.local.json`, `.claude/forge.local.json` |
| Brief | `docs/project-brief.md` | `.claude/project-brief.md` |
| Work files | `docs/work/` | `.claude/work/` |
| In git | Yes | No. `.claude/` and `CLAUDE.local.md` are listed in `.git/info/exclude` |

Files that the team already tracks stay tracked. In personal mode a new file under `.claude/` that you do want to commit needs `git add -f`. Running `apply.mjs --mode shared` later moves the setup to the shared files and ends the hiding.

If the team already uses this plugin, a personal setup adds only your own rules. The team's check and hooks stay in charge.

## The check hook

`forge-check.mjs` runs the check command when the agent wants to end its turn.

| Situation | What happens |
| --- | --- |
| Nothing changed since the last good run | Nothing, in well under a second |
| Files changed, the check passes | Silent. A later commit of the same files does not start a second run |
| Files changed, the check fails | The agent gets the end of the output and goes back to work |
| It fails three times without a change, or ten times in a row | The agent may stop, and you see that the work is **not verified** |
| The check runs too long | It is stopped with everything it started, and you see that the work is **not verified** |
| It already failed before this session, or before `/clear` | You are told. The agent is not sent to repair it. After a change by the agent it blocks once and says that the failure is older |
| Files change while the check runs | They are checked at the next stop |
| There is no check command yet, but there is code | The agent is asked once to find one |
| The configuration is broken, or the files cannot be listed | You are told that the check did not run |

It follows the agent into another git worktree, keeps projects in one repository apart, and sees changes inside submodules. In a folder without git it compares sizes and times instead.

Its memory is a small file in the `.git` folder, or in the temporary folder of the system where there is no git. It adds nothing to the repository.

## The format hook

`forge-format.mjs` runs the project's own formatter on each file the agent edits. A tool from `node_modules` is started directly, which is faster than `npx`, and nothing is ever downloaded. Files outside the project and formatters that are not installed are skipped. A formatting error goes back to the agent, because it usually means a syntax error.

## Configuration

`.claude/forge.json` in the target project:

```json
{
  "version": 1,
  "mode": "shared",
  "check": {
    "command": "./mvnw -q test",
    "windows": "mvnw.cmd -q test",
    "timeoutSeconds": 600,
    "ignore": ["*.md", "docs/**"]
  },
  "format": [{ "ext": ["ts", "vue"], "command": "npx prettier --write {file}" }]
}
```

| `check` | Meaning |
| --- | --- |
| an object | Run this command. `windows`, `timeoutSeconds` and `ignore` are optional |
| `null` | Not known yet. The hook asks for it once there is code |
| `false` | Switched off on purpose |

A pattern in `ignore` without a slash matches a file name anywhere. One with a slash starts at the project folder. The hook files themselves are updated by `apply.mjs`, so changes in them are lost.

## What the audit finds

| Code | Level | Meaning |
| --- | --- | --- |
| `no-instructions` | error | No `AGENTS.md` or `CLAUDE.md` |
| `agents-md-ignored` | error | Claude Code skips `AGENTS.md`, because a `CLAUDE.md` here or in a folder above exists and nothing imports it |
| `dead-reference` | error | A link or import points to a file that does not exist. A path in inline code is only a warning |
| `skills-not-loaded` | error | Skills exist only in `.agents/skills/`, which Claude Code does not read |
| `skill-no-description` | error | A skill without a description |
| `too-big-for-codex` | error | `AGENTS.md` is over 32 KiB, the default limit of Codex |
| `placeholder`, `brief-open` | error | A template placeholder or an open question was left behind |
| `secret-tracked` | error | `.env` or a `.local` env file is tracked by git. Files that frameworks commit, such as `.env.production`, give a warning, and only if a key that looks secret has a value |
| `hook-missing`, `hook-not-shared` | error | A hook runs a file that does not exist, or that git keeps from teammates |
| `check-not-wired`, `bad-json` | error | The settings are broken |
| `too-long` | warning | An instruction file is over 200 lines or 20 kB |
| `several-processes` | warning | Traces of more than one process system in the files of the project |
| `other-process-plugin` | warning | An enabled plugin brings its own process or style, for example Superpowers. Reads the names of enabled plugins in the project's and your own settings |
| `no-check` | warning | Nothing makes the agent run the checks |
| `no-git` | warning | The folder is not a git repository |
| `secret-readable` | warning | The project settings let the agent read env files |
| `secret-in-config` | warning | A Spring configuration file holds a literal password or key |

It names keys, never values. Run it by hand with `node scripts/audit.mjs <project>`. The exit code is 2 when there is an error.
