# Contributing to Bieber Forge

Bieber Forge has one maintainer, Bieber Kieu. These rules keep review time short.

## Before you start

1. For anything larger than a typo or a clear bug, open an issue first.
2. Read [AGENTS.md](AGENTS.md). It is short and holds the rules for humans and agents alike.
3. Read the principles in [docs/design.md](docs/design.md). The most common reason to decline a change is that it adds a sentence where a check would do, or a feature without a real case behind it.

## Setup

You need Node.js 22 or later, git and Claude Code. There is nothing to install.

```sh
git clone https://github.com/kieutrongthien/bieber-forge.git
cd bieber-forge
npm run check            # tests and plugin validation
claude --plugin-dir .    # a session with your working copy
```

## Making a change

- **Scripts and hooks:** write a test that fails without your change, in `tests/forge-check.test.mjs` for the check hook and in `tests/forge.test.mjs` for the rest.
- **Rules and skills:** the tests only guard their size and links. For `hooks/rules.md`, `work` and the reviewer, run the evals before and after, and put both results in the pull request. See [Evals](#evals).
- **Templates and the interview:** try them in a real or sample project, and describe what the agent did before and after.
- **Dependencies on other plugins** are not accepted.
- Add a line under `Unreleased` in [CHANGELOG.md](CHANGELOG.md).

## Evals

`evals/` holds small projects with a task and graders. Each case runs with the plugin and without it.

```sh
claude plugin eval . --scaffold --allow-tools Write Edit Bash --max-cost-usd 20
claude plugin eval . --scaffold --allow-tools Write Edit Bash --case refund-money --runs 5
```

- Every run is a real session on your account. `--max-cost-usd` sets a ceiling. It also counts against your usage limits.
- `node evals/compare.mjs` compares several plugins on the same cases. See the head of the file. `--fill` runs only what is missing, `--no-shell` is for a machine where the sandbox cannot start.
- A change is designed on the cases in `evals/` and judged on those in `evals-holdout/` (`--set holdout`). To try a change without putting it in the plugin, put its files in `evals/variants/<name>/` and run `--plugin forge=.+evals/variants/<name>`.
- `--scaffold` runs the `fixture.sh` of each case on your machine.
- `Bash` needs a sandbox. On Linux that is `bubblewrap` and `socat`. On some Ubuntu systems AppArmor blocks it: every command then fails with `apply-seccomp`. Check the first trace, and leave `Bash` out if that happens. The agent then cannot run anything, so step 4 of `work` is not measured.
- The report is published to claude.ai as a private page unless you add `--no-publish`.
- Three runs show large differences only. Do not read much into 0.1.
- A new case comes from a mistake that really happened.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/), for example `fix(hooks): detect edits made in the same second as a commit`. No `Co-Authored-By` or "Generated with" lines.

## AI-assisted contributions

AI tools are welcome. Say in the pull request which ones you used and for what. You must be able to explain every line.

## Releasing

For the maintainer:

1. Move the `Unreleased` entries in `CHANGELOG.md` under the new version and date.
2. Set the same `version` in the `plugin.json` of `.claude-plugin/`, `.codex-plugin/` and `.antigravity-plugin/`. A test compares them.
3. Merge to `main`, then run `claude plugin tag --push`.

## License

By contributing you agree that your contribution is licensed under the [Apache License 2.0](LICENSE).
