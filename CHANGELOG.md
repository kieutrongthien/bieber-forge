# Changelog

Notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

Version 0.3.0: the rules are in every session.

### Added

- A hook that puts [short rules for changing code](hooks/rules.md) into every session, about 450 tokens. Before, the method stood only in the skill `work`, which rarely started on small models. Switch it off with `"rules": false` in `.claude/forge.json` or with `BIEBER_FORGE=off`.
- 26 new eval cases in JavaScript and Python. The 16 newest are the holdout set, the others are development cases.
- Results on 34 unseen cases: Forge scores above Superpowers on Haiku 5.5, by more than the noise. [Design](docs/design.md#what-the-evals-show) also lists three methods that did not help and were left out.

### Changed

- Node.js has to be on the `PATH` in every session, not only in projects that `init` prepared.
- The limit for what every session pays went from 300 to 600 estimated tokens.

### Fixed

- The benchmark copies a plugin over another on Windows with Node.js 22, also when the path has letters such as "ử".

### Removed

- The benchmark variant `remind`. The rules replace it.

## [0.2.0]

One plugin for the whole life of a project.

### Added

- `work`: features, bugs, refactors and unfinished work, from acceptance checks to proof. It starts by itself when a task is more than a small edit.
- `docs/work/`: one file for each large piece of work, so a later session can continue it.
- `/bieber-forge:release`: releases with a way back, and what to do when production is broken.
- The audit reports enabled plugins that bring a second process (`other-process-plugin`).
- Token limits that the tests enforce, and eval cases that compare the plugin with plain Claude Code.
- `evals/compare.mjs`: compares plugins on the same cases. Runs that end in an error are left out, and `--fill` runs only what is missing.
- CI that runs the tests on Linux, macOS and Windows with Node.js 22 and 24, and validates the plugin.

### Changed

- `work` starts for every code change except a typo or an edit you spelled out. It finds the callers before it sizes the task: a refactor and a change to shared code are no longer small. Small work also reads the reference for its task. In a benchmark against Superpowers on Haiku 5.5 the skill did not start on a bug with a shared cause or on a refactor, and the agent left the shared bug in place and merged two functions that behave differently.
- The evals benchmark lets agents run shell commands, as the cases allow, and reads each trace to show which of its own skills a plugin started.
- The reviewer compares with the acceptance checks, looks for unsafe code and for weakened tests, and is asked once.
- Generated `AGENTS.md` files describe the process by task size without naming other plugins.

### Removed

- Companion plugins: `companions.json`, its installer, and the `--env` option of `apply.mjs` that only they needed. Plugins you installed with version 0.1 stay installed. `/bieber-forge:doctor` shows which ones compete.
- An unused template for a `verify` skill.

## [0.1.0]

First version.

### Added

- `/bieber-forge:init`: scan, ground rules, companion plugins, interview, setup and proof for new and existing projects, and a first version for new ones.
- `/bieber-forge:learn`: turns a mistake of the agent into a permanent guard.
- `/bieber-forge:doctor`: audits and repairs the agent setup of a project.
- `bieber-forge:reviewer`: an agent that reviews finished work against the project brief.
- Hooks that run the project's check before the agent stops, and format the files it edits. The check hook reports whenever it could not check.
- Shared and personal mode, so the setup can stay out of a repository that belongs to someone else.
- A catalog of companion plugins, with suggestions by technology.
