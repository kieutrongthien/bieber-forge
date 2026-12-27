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
- **Skills and templates:** try them in a real or sample project, and describe in the pull request what the agent did before and after. The tests cannot judge wording.
- **Companion plugins:** see [docs/customizing.md](docs/customizing.md#adding-a-companion-plugin). Say what the plugin adds to every session.
- Add a line under `Unreleased` in [CHANGELOG.md](CHANGELOG.md).

## Commits

[Conventional Commits](https://www.conventionalcommits.org/), for example `fix(hooks): detect edits made in the same second as a commit`. No `Co-Authored-By` or "Generated with" lines.

## AI-assisted contributions

AI tools are welcome. Say in the pull request which ones you used and for what. You must be able to explain every line.

## Releasing

For the maintainer:

1. Move the `Unreleased` entries in `CHANGELOG.md` under the new version and date.
2. Set the same `version` in `.claude-plugin/plugin.json`.
3. Merge to `main`, then run `claude plugin tag --push`.

## License

By contributing you agree that your contribution is licensed under the [Apache License 2.0](LICENSE).
