# Changelog

Notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

First version, 0.1.0.

### Added

- `/bieber-forge:init`: scan, ground rules, companion plugins, interview, setup and proof for new and existing projects, and a first version for new ones.
- `/bieber-forge:learn`: turns a mistake of the agent into a permanent guard.
- `/bieber-forge:doctor`: audits and repairs the agent setup of a project.
- `bieber-forge:reviewer`: an agent that reviews finished work against the project brief.
- Hooks that run the project's check before the agent stops, and format the files it edits. The check hook reports whenever it could not check.
- Shared and personal mode, so the setup can stay out of a repository that belongs to someone else.
- A catalog of companion plugins, with suggestions by technology.
