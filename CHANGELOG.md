# Changelog

Notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.9.0] - 2027-01-02

Version 0.9.0: Clear projects, whichever tool opens them. Work, decisions and next steps stand in the repository, a gate in git holds for people and every AI tool, `init` has a short path for existing projects, and the hooks also run in Codex and Antigravity.

### Changed

- The first official release. The status "early" is gone. The README is written anew: how to start, several AI tools on one project, how to update, and what was tried in real sessions and what was not.
- New goal: whoever opens a project, a person or any AI tool, gets the same correct facts and does what was asked. Scoring higher than other plugins is no longer a goal. The README and the design document say so.
- The next step of ad-hoc work stands in the `Now` section of its work file, which is in git. `.claude/HANDOFF.md` is for roadmap slices and milestones. Work files also hold the request in its original words, what is not wanted, and the paths they may change. Finished work moves to `docs/archive/` instead of being deleted.
- An agent may push to and merge into the main branch when the user asks for it. `--protect-branch` makes Claude Code ask before such a push. It refused it before. Projects that are set up keep their rule. `init` also said that merges are stopped, which was never true.
- `/bieber-forge:handoff` writes into the work file, and `handoff status` shows all open work.
- `init` reads the diff after it tries a command for `AGENTS.md`, and traces an existing example before it writes a list of places that change together. In a trial, one untried command and one incomplete list in our own documents led a session astray.
- **`init` has a short path for existing projects, and it is the default there:** it reads the project, makes one proposal with at most four questions, puts old plans in order, wires the check and writes a short `AGENTS.md`. The interview and the project brief are for new projects and for `/bieber-forge:init full`.

### Added

- A logo and an icon, named in the manifests for Claude Code, Codex and Antigravity. `docs/brand.md` and `assets/template.svg` say how the next plugin of the same family gets its own.
- **Codex and Antigravity:** `apply.mjs --host codex --host antigravity` runs the guard, the formatter and the check in these tools too, and gives them the reviewer. The plugin itself can be installed in both. Tried in real sessions of Antigravity, where it finished work that Claude Code had begun. For Codex it is tested only with the input that its documents describe.
- `forge-status` shows a plan as it stands on the branch where the work went on, and says where that is. Before, a tool in the main folder read the old draft.
- **Wishes that change:** the brief has a table `Changed`, and `forge-status.mjs` names open work that was agreed before.
- **`/bieber-forge:handoff client`** writes one page for whoever takes over the project: what runs, what was accepted, which accounts and settings there are (names only), and what nobody proved.
- **A level for the project** (`apply.mjs --level trial|product|production`): the scan shows what a professional project of that size has, and the audit names what is missing and was not declined.
- New audit findings `dead-command` and `doc-dead-link`: documents that say to run or to read what is gone.
- **`/bieber-forge:doctor questions`**: a fresh agent answers questions about the project, and its mistakes show what the documents lack.
- **`scripts/docs-move.mjs`** moves documents to the archive or another folder and corrects the links from and to them. It overwrites and deletes nothing. `init` and `doctor` use it.
- `doctor` puts plans in order the way `init` does, and the new audit finding `status-not-named` points out a setup that does not tell agents where the open work is.
- `init` and `doctor` read a command before they run it, run nothing that writes before the user agreed, and never clean up over work that is not committed.
- **The gate (`forge-gate.mjs`):** `apply.mjs` adds it to the git hooks of the clone, beside hooks that are there, so it holds for Claude Code, Codex, Antigravity and people alike. A commit is stopped by secrets, weakened tests, and a red zone (`--red`) without a person's yes. It warns about files outside the agreed work, files another session works on, and large changes nobody wrote down. A push runs the project's check. `--ci` does all of it in CI. Every clone needs `--install` once. `--gate off` leaves it out.
- **`forge-status.mjs`:** what is open, the next step, who works on it, branches that are not merged, the last check, what needs a person's yes, and what contradicts the rest, in at most 400 tokens. Sessions start with the open work, if there is any.
- **Claims:** a session says that it works on a work file, and every other tool and worktree on the computer sees it.
- **`scripts/docs-map.mjs`** lists all documents, whether anything leads to them, and what probably became of each plan. New audit findings: `plan-scattered`, `plan-done-but-open`, `plan-status-unknown`, `doc-unreachable`.
- `"docs"` and `"mainBranch"` in `.claude/forge.json`, for projects with an order of their own.

### Fixed

- Agents may run ordinary commands such as `cd src; cat a.js` again. The deny rules for env files made Claude Code refuse them or ask each time. `forge-guard.mjs` now keeps env files from being read or changed. Projects that are set up already keep the rules until you run `apply.mjs --drop-env-rules`.
- The repo map of a Java, Kotlin or PHP project took a minute for 5,000 files and now takes less than a second. Copied libraries and minified files no longer stand at its top.

## [0.8.0]

### Fixed after the same project was built a second time

- New `ui.pages` in `.claude/forge.json`: `forge-ui.mjs` opens the real pages in the installed Chrome or Edge, on a phone and on a computer screen. It fails on error pages, script errors, pages wider than the screen, words broken into single letters and oversized checkboxes, and saves screenshots in `.forge-look/` for the worker and the reviewer. `design` sets it up with the new `apply.mjs --ui <file.json>`. The demo bundle says when no gate opened a page. Run `/bieber-forge:doctor` or `apply.mjs` to get the new hook file.
- `factory-loop.mjs` ends with `usage_limit` as soon as the account has no usage left. Before, it tried the slice three times and called it `blocked`, with a question for the product owner.
- `work` and `holdout` can update `.claude/HANDOFF.md` in headless sessions. `apply.mjs` installs the command, `node .claude/hooks/forge-handoff.mjs --from HANDOFF.draft.md`, and allows exactly this one in the settings of the project. The start of a session names it.
- The demo bundle shows the first five points of each slice and folds the rest. Workers are asked for at most five, without work of other slices.
- Long texts of the reviewer, the workers and blocked slices are no longer cut without a mark.

### Fixed after a medium project was built from init to release with headless Claude Code

- The PO demo bundle has a section "What the Builders Report". It shows what each worker could not check, the faults it left and the choices it made (`FORGE-NOTE:` lines), and the summary of the reviewer. Before, the loop dropped all of this and showed only `verified`.
- The demo bundle calls a requirement `partial` while one of its slices in another milestone is open, and says which holdout scenarios passed and which were not run. A scenario that names a slice is no longer proof for another slice.
- With `--parallel`, a blocked slice no longer stops the slices beside it. They finish and are merged, no new slice starts, and the handoff lists the questions of all blocked slices. The cost of a session that had to be stopped is reported as unknown instead of $0.
- Workers may run `forge-arch.mjs` and `forge-ui.mjs` when the project has switched them on.
- The default of `--slice-max-usd` leaves money for every parallel slice. Limits that cannot are reported.
- New `scripts/handoff.mjs`: `design`, `handoff` and `release` can update `.claude/HANDOFF.md` in headless sessions too.

### Fixed after a real run from init to release with headless Claude Code

- `factory-loop.mjs`: a `State: blocked` left in `.claude/HANDOFF.md` no longer ends the next run before any gate. A worker that may not write that file reports its blocker as `FORGE-BLOCKED: <question>`. A session that changes no file is not retried.
- `--worktree` and `--parallel` use `~/.bieber-forge/worktrees/` instead of `.git/forge/worktrees/`, which Claude Code would not edit.
- Workers may run the project's check and read the plugin's files, and are told not to commit when the loop commits. Ignored permission rules of an untrusted folder are reported as a warning.
- The reviewer is told which gates already passed, so it no longer rejects a slice only because it cannot run tests in plan mode.
- A failed review repeats the review, not the slice. A reviewer that fails twice ends the run as `blocked`. A review that used up its money, or would start on less than $0.50, ends it with `budget_reached` and names the limit to raise. With `--parallel` it first waits for the other slices to give back their reservations, and an unreviewed slice stays on its `forge-worker/` branch.
- Workers are told not to start a command with `cd`, because Claude Code refuses a folder change before git, and not to write `.claude/HANDOFF.md`, because the loop does.
- A handoff that cannot be written is a warning and no longer loses the result and the log of the run.
- `factory-loop.mjs --allow-tool <rule>` (repeatable) lets Claude Code workers run more than the project's check, for example to try the app they built. The reviewer does not get these rules.
- The next worker on a slice is told what stopped an earlier run on it, so it asks an unanswered question again instead of guessing.
- A run that ends on `--max-usd`, `--max-tokens` or `--max-slices` writes `.claude/HANDOFF.md` with the next slice. A `--worktree` or `--parallel` run also leaves its handoff in the main checkout, with the branch to merge. A handoff that the loop did not write is backed up in `.git/forge/handoffs/` before it is replaced. After a worktree run, one about another milestone is kept.
- The reference of `design` describes the `Depends` and `Paths` columns, and `docs/how-it-works.md` lists the known limits of the loop.
- A roadmap cell such as `REQ-01 to REQ-06` counts every requirement in the range, not only the two ends.
- Slice commits cut the subject between words and drop the slice's finished work file.
- The demo bundle says what each requirement asks and how to try it.
- `audit.mjs` takes `--dir` and refuses unknown options. `apply.mjs --arch <file.json>` writes the architecture rules.

Version 0.8.0: Tri-Runtime Failover, Dynamic Model Tiering, Blast-Radius Repo Maps & PO Demo Traceability — headless Gemini CLI adapter (`GeminiAdapter`) with 3-hop quota failover, risk-based model tiering & retry escalation, zero-dependency blast-radius context packing (`forge-map.mjs`), read-only `REQ-xx` traceability & automatic PO Milestone Demo Bundles (`trace-matrix.mjs`), `GEMINI.md` sync (`apply.mjs --gemini`), and living-doc drift detection in `audit.mjs` at zero extra static session tokens (`572 / 600`).

### Added

- **Tri-Runtime Failover & `GeminiAdapter` (`scripts/runner-adapters.mjs`, `scripts/apply.mjs`):**
  - Added `createGeminiAdapter` (`gemini -p "" --output-format json --approval-mode yolo|plan`), `parseGeminiJson` (flat + nested `stats.models` token/cost extraction, fenced JSON verdict extraction, `RESOURCE_EXHAUSTED` quota detection), and bounded `git diff <baseCommit>..HEAD` (<= 24 KiB) embedded into reviewer stdin so headless plan-mode reviews never block on interactive tool approval.
  - Upgraded `createFailoverAdapter` to N-hop failover chains (`--fallback codex,gemini` or repeatable `--fallback`), automatically stripping runtime-specific `ctx.model` overrides when crossing runtime boundaries.
  - Added `scripts/apply.mjs --gemini` (shared mode only) to create or idempotently append `@AGENTS.md` to `GEMINI.md` without removing existing user notes.
- **Dynamic Model Tiering & Retry Escalation (`scripts/factory-loop.mjs`, `scripts/loop-report.mjs`):**
  - Added `selectSliceModel` and CLI flags (`--runner gemini`, `--fallback codex,gemini`, `--gemini-model`, `--model-small`, `--model-large`, `--escalate-model`, defaulting `--model` to `"sonnet"` only when `--runner claude`). Routes `small`/`medium`/`large` slices on the primary runtime and escalates automatically on retry attempt `>= 2`.
  - Extended `scripts/loop-report.mjs` with `escalations` count and per-`<runtime>:<model>` breakdown (`byModel`).
- **Zero-Dependency Repo Map & Blast-Radius Context Packer (`templates/hooks/forge-arch.mjs`, `scripts/forge-map.mjs`):**
  - Exported pure `buildImportGraph(root)` from `templates/hooks/forge-arch.mjs` (zero external dependencies; still imports only `node:*` and `./forge-common.mjs`).
  - Added `scripts/forge-map.mjs` (`extractExports`, `buildRepoMap`, CLI) extracting exported symbols across JS/TS, Python, Go, Java/Kotlin, and PHP with depth-bounded inbound/outbound blast-radius traversal and strict `--max-tokens` truncation + omission trailer.
  - Automatically injected blast-radius maps into `factory-loop.mjs` worker prompts (`<= 900` tokens) and reviewer prompts (`<= 900` tokens); disable via `--no-context-map`.
- **PO Milestone Demo Bundle & Living-Doc Drift Detection (`scripts/trace-matrix.mjs`, `scripts/audit.mjs`):**
  - Added `scripts/trace-matrix.mjs` (`buildTraceMatrix`, `hasSliceEvidence`, `readHoldoutMetadata`, `collectSliceCommits`, `collectLoopSliceMap`, CLI) correlating brief `REQ-xx`, roadmap slices, git `feat(<sliceId>):` commits & test files, read-only holdout metadata (`{ id, req, slice, milestone }` only—never leaking holdout commands or symptoms), and loop telemetry. Writes PO Demo Bundles strictly under `<gitCommonDir>/forge/demos/` (auto-generated at `milestone_demo` in serial and parallel loop modes).
  - Added 3 deterministic checks in `scripts/audit.mjs`: `gemini-md-unlinked` (error), `arch-dir-undocumented` (warning, requiring subdirectory-specific `arch.layers` coverage rather than broad `src/**`), and `req-done-untested` (warning, sharing `hasSliceEvidence` with `trace-matrix.mjs`).
  - Updated `/bieber-forge:design` and `/bieber-forge:release` to reference `forge-map.mjs`, `apply.mjs --gemini`, `trace-matrix.mjs`, and the new audit codes.
- **Gate Integrity & Trust Hardening:**
  - Refactored serial and parallel loop backpressure into a shared `runSliceGates()` pipeline in `scripts/factory-loop.mjs` executed strictly from the trusted plugin `templates/hooks/` (never from the agent-writable worktree), and fixed serial-mode `large` slices so `not_ready` reviews always re-run after retries.
  - Added harness/check-command tampering protection (blocking unauthorized slice edits to `.claude/hooks/`, `.claude/forge*.json`, `.claude/settings*.json`, or `package.json` scripts referenced by `check.command`; override with `--allow-meta-edits`), required a configured check command by default (`--allow-no-check` marks `checkStatus: "not_run"` / `checkPassed: null` and never `verified`), and flagged deleted test files (`test-file-deleted`) in `templates/hooks/forge-test-integrity.mjs`.
  - Added `--max-tokens` hard ceiling and unmetered-USD warnings for Codex, Gemini, and timed-out Claude sessions (`tokensSpent`, `token_budget_reached`).
  - Removed `--reveal` and `--print-dir` from the installed project hook `templates/hooks/forge-holdout.mjs` and moved PO authoring/reveal debugging into plugin-side `scripts/holdout-admin.mjs`.
  - The tampering guard of the serial loop compares every attempt with the state before the first one. A changed check command no longer passes on a retry, and an attempt that puts the files back does.
  - PO Demo Bundles call a requirement `verified` only when each of its slices has proof. A holdout that never ran is no longer proof, and `holdoutPassed` is `null` when no scenario matched.
  - In a new project, `S1.1` is built with `/bieber-forge:work` and committed, and `factory-loop.mjs` takes over from `S1.2`. The error for a missing check says so.

## [0.7.0]

Version 0.7.0: Factory Shield, Parallel DAG Loop & UI Craft Gate — deterministic `PreToolUse` security guard (`forge-guard.mjs`), anti-reward-hacking test integrity & diff-scoped mutation gate (`forge-test-integrity.mjs`), parallel DAG slice execution with Serial Merge Queue (`dag-lib.mjs` + async `AbortSignal` adapters + `factory-loop.mjs --parallel`), and mechanical UI craft gate (`forge-ui.mjs`) at zero extra static session tokens (`572 / 600`).

### Added

- **Deterministic `PreToolUse` Security Guard (`templates/hooks/forge-guard.mjs`):**
  - Blocks hardcoded secret writes (`sk-ant-`, `sk-`, `AKIA`, `ghp_`, `github_pat_`, `AIza`, Slack/Stripe tokens, private key blocks) across `Write`, `Edit`, `MultiEdit`, `Bash`, and `PowerShell` without ever echoing the matched secret value, while ignoring placeholders, `forge-guard-ignore`, and configured `guard.allowPaths`.
  - Blocks credential exfiltration commands combining sensitive paths (`.env`, `~/.ssh`, `~/.aws/credentials`, `~/.kube/config`, `.npmrc`, `.pypirc`, `.netrc`, excluding `.env.example`/`.env.sample`) with network/transfer tools, plus remote pipe-to-shell commands (`curl | bash`, `iwr | iex`).
  - Wired automatically by `scripts/apply.mjs` (disable via `--guard off` or `"guard": false`).
- **Anti-Reward-Hacking Test Integrity & Diff-Scoped Mutation Gate (`templates/hooks/forge-test-integrity.mjs`):**
  - Inspects git diff + untracked files against `--base` to catch skipped/focused tests (`.skip`, `.only`, `xit`, `@pytest.mark.skip`, `t.Skip`), net assertion removal or commented-out assertions in modified test files, and blanket lint/type suppressions (`@ts-nocheck`, `@ts-ignore`, blanket `/* eslint-disable */`, `# noqa`, `//nolint`), while allowing targeted rule disables and string literals.
  - Opt-in `--mutate` (or `testIntegrity.mutate: true`) runs a diff-scoped lightweight mutation probe (up to `maxMutants` single-line operator flips on changed source lines, restoring exact original bytes including CRLF in `finally`) to verify tests catch real faults.
- **Parallel DAG Slice Execution & Serial Merge Queue (`scripts/dag-lib.mjs`, `scripts/runner-adapters.mjs`, `scripts/worktree-lib.mjs`, `scripts/factory-loop.mjs`):**
  - Extended `scripts/roadmap-lib.mjs` with optional `Depends` and `Paths` (path leases) columns and `markSliceStatus()`; slices without `Paths` acquire an exclusive repo lock for 100% backward compatibility.
  - Upgraded `scripts/runner-adapters.mjs` from `spawnSync` to async `spawn` with `AbortSignal` and cross-platform process-tree cancellation.
  - Added `--parallel <N>` and `--mutate` to `scripts/factory-loop.mjs`: runs up to `N` path-disjoint ready slices concurrently in short-lived worker worktrees, enforces path-lease compliance, enforces hard-cap `--max-usd` reservation, cancels siblings immediately on fatal blocks while preserving merged commits, and integrates slices sequentially via a Serial Merge Queue with post-merge re-checks and rollback.
- **Mechanical UI Craft Gate (`templates/hooks/forge-ui.mjs`):**
  - Zero-dependency static analyzer enforcing optional `.claude/forge.json -> ui` rules: `ui-raw-color` outside `tokenFiles` (ignoring `#anchor`, `#id`, JS `#private`, and comments), `ui-ai-slop` (Lorem Ipsum and default purple/indigo gradients), `ui-a11y` (`<img>`, clickable `<div>`/`<span>`, `role="dialog"`, icon-only `<button>`), `ui-reduced-motion`, plus optional project `ui.command` (skipped under `--static-only` in parallel workers).
- **Audit, Telemetry & Skill Wiring:**
  - Added `guard-config-invalid`, `test-integrity-config-invalid`, `ui-config-invalid`, `roadmap-dep-unknown`, and `roadmap-dag-cycle` checks in `scripts/audit.mjs`.
  - Extended `scripts/loop-report.mjs` with `testIntegrity`, `ui`, and `postMerge` failure counters and recurring guard suggestions.
  - Updated `/bieber-forge:design` and `/bieber-forge:release` (`forge-test-integrity.mjs --base <last tag>` and `forge-ui.mjs`).

### Fixed

- Fixed worktree path resolution in `scripts/factory-loop.mjs` so `forge-test-integrity.mjs`, `forge-arch.mjs`, `forge-ui.mjs`, and `forge-holdout.mjs` always pass `--dir <worktree>` instead of falling back to `CLAUDE_PROJECT_DIR` (`callerRoot`) when local hooks exist inside a worktree.

## [0.6.0]

Version 0.6.0: Factory Governance — deterministic architecture fitness (`forge-arch.mjs`), multi-runtime Claude/Codex adapters with automatic quota failover and structured JSON review verdicts, isolated `--worktree` execution with transactional slice commits, and grounded loop telemetry at zero extra static session tokens.

### Added

- **Deterministic Architecture Fitness (`templates/hooks/forge-arch.mjs`):**
  - Zero-dependency static analyzer enforcing `.claude/forge.json -> arch` rules (`layers` with `from`/`forbid`/`allow`, `noCycles` 3-color DFS cycle detection, `maxFileLines`, `ignore` globs) across JS/TS, Python, Go, Java, Kotlin, and PHP.
  - Automatically copied by `scripts/apply.mjs`, audited via `arch-config-invalid` in `scripts/audit.mjs`, enforced as stage-2 backpressure in `scripts/factory-loop.mjs`, and referenced in `/bieber-forge:design` and `/bieber-forge:release`.
- **Multi-Runtime Adapters, Quota Failover & Structured JSON Reviewer (`scripts/runner-adapters.mjs`):**
  - `createClaudeAdapter` upgraded with `--json-schema` for strict structured review verdicts (`verdict: "ready" | "not_ready"`, `summary`, `blockingFindings`).
  - `createCodexAdapter` invoking `codex exec - --sandbox workspace-write|read-only --color never --ephemeral --json --output-schema ... -o ...` with JSONL usage/error parsing.
  - `createFailoverAdapter` enabling `--runner claude|codex`, automatic quota/rate-limit failover (`--fallback codex|claude`), and cross-model adversarial review (`--reviewer-runner`).
- **Worktree Isolation & Transactional Slice Commits (`scripts/worktree-lib.mjs`):**
  - `--worktree`, `--worktree-branch`, `--commit-slices`, and `--rollback-on-fail` options on `scripts/factory-loop.mjs` running milestones inside `<gitCommonDir>/forge/worktrees/` on a dedicated `forge/<milestone>-<stamp>` branch, safely copying `.worktreeinclude` files (blocking `..` and `.git` traversal) while leaving the caller's checkout untouched.
- **Grounded Loop Telemetry (`scripts/loop-report.mjs`):**
  - Summarizes `.git/forge/loop-runs/*.json` into First-Pass Yield, total/mean USD & seconds per slice, quota failovers, gate failure breakdown (`check`, `arch`, `holdout`, `reviewer`, `error`, `blocked`), and recurring guard candidates wired into `/bieber-forge:learn --from-loop`.
- **Hard Multi-Constraint Sonnet Benchmark (`evals-factory-hard/`):**
  - Added 3 unseen multi-constraint factory cases (`adversarial-ui-ops-console`, `arch-layer-migration-cycles`, `ledger-multi-caller-invariants`) wired into `evals/compare.mjs --set factory-hard` and measured on Sonnet against No plugin and Superpowers 7.1.0 (results documented in `docs/design.md` and `docs/improvement-plan.md`).

### Fixed

- Hardened `scripts/roadmap-lib.mjs` (blank-line header resets, ignoring `###` subheadings outside `## Milestones`), `scripts/apply.mjs` (preserving custom `projectId` on `--holdout external`, allowing dot-prefixed folders like `..holdouts`, nested Windows backslash holdout deny rules), `templates/hooks/forge-holdout.mjs` (`--dir` flag, `realpathSync.native` fallback, null-entry filtering in `--all`, Ctrl-C cleanup, capped tail reads), `templates/hooks/forge-arch.mjs` (Go raw backtick strings, JSX closing tags, >40 named imports, multiline Python relative imports), `scripts/audit.mjs` (`posix` import for `~/.claude.json`, hardened shell deny verification, `forge.local.json` arch error attribution, post-disable MCP source attribution), `scripts/factory-loop.mjs` (column-aware `Status` rollback, `--rollback-on-fail` guard, worktree cleanup hints), `scripts/worktree-lib.mjs` (skipping heavy dependency dirs in `.worktreeinclude`), and `templates/hooks/forge-common.mjs` (isolating foreign `CLAUDE_PROJECT_DIR` in `readConfig()`).
- Tightened `skills/work/SKILL.md` reference-loading discipline (cap at 1–2 references not already specified in project docs, guard `reviewer` to work-file or 3+ file changes, explicitly report open brief assumptions). Static session budget remains unchanged (`572 / 600` tokens), medium work `1,454 / 1,500`, large work `3,627 / 6,000`.

## [0.5.0]

Version 0.5.0: Autonomous Factory — hybrid hidden PO holdouts, Claude-first fresh-context Ralph Loop (`1 Slice = 1 fresh session`), and deterministic prompt-cache / MCP bloat hygiene at zero extra static session tokens.

### Added

- **Hybrid Hidden PO Holdouts:**
  - `/bieber-forge:holdout` skill (`disable-model-invocation: true`) to author PO black-box holdout scenarios traced to `REQ-xx`, slices, and milestones.
  - Self-contained blind runner `templates/hooks/forge-holdout.mjs` (`--slice`, `--milestone`, `--all`, `--json`, `--reveal`) returning ONLY `symptomOnFail` in default blind mode so holdout source code and stderr/stdout never leak to the builder.
  - Default external store `~/.bieber-forge/holdouts/<project-id>/` (overrideable via `BIEBER_FORGE_HOLDOUT_HOME`, shared across git worktrees via `holdoutDir()` in `templates/hooks/forge-common.mjs`) plus opt-in team repo mode (`scripts/apply.mjs --holdout-dir <path>`) protected by `permissions.deny` rules (`Read`, `Edit`, `Write`, `Bash`, `PowerShell`) and `holdout-unprotected` error auditing.
- **Claude-First Fresh-Context Ralph Loop:**
  - Deterministic roadmap parser `scripts/roadmap-lib.mjs` (`parseRoadmap`, `nextSlice`) driving the autonomous slice loop.
  - `scripts/factory-loop.mjs` orchestrator running one Slice per fresh `claude -p` session with deterministic backpressure (project check + blind `forge-holdout.mjs` + 1 independent `reviewer` pass for `large` slices), hard safety rails (approved roadmap gate, clean git working tree gate, immediate halt on `State: blocked`, `--max-retries`, `--max-usd` / `--slice-max-usd`, JSON run logs under `.git/forge/loop-runs/`), and clean halt at `State: milestone_demo`.
- **Prompt-Cache Stability & MCP / Context Bloat Hygiene:**
  - Three new deterministic checks in `scripts/audit.mjs`: `mcp-bloat` (active MCP server names only—never leaking env values or secrets), `cache-buster-in-instructions` (volatile timestamps/SHAs/`## Current Status` in `AGENTS.md`/`CLAUDE.md`/`CLAUDE.local.md`/`GEMINI.md`), and `unscoped-rules-bloat` (`.claude/rules/*.md` without `paths:` exceeding 2,000 estimated tokens).
  - Byte-stability prompt-cache test for `hooks/start.mjs` in `tests/start-hook.test.mjs`.

### Changed

- `/bieber-forge:doctor` updated with actionable repairs for `mcp-bloat`, `cache-buster-in-instructions`, `unscoped-rules-bloat`, and `holdout-unprotected`.
- `/bieber-forge:design` handover references optional `/bieber-forge:holdout` before autonomous execution; `/bieber-forge:release` Quality & Security gate runs `node .claude/hooks/forge-holdout.mjs --all` when holdouts exist.
- Static session budget remains unchanged (`572 / 600` tokens), medium work `1,446 / 1,500`, large work `3,619 / 6,000`.

## [0.4.0]

Version 0.4.0: Veteran Software Factory — full lifecycle from zero or brownfield to production release, with cross-tool handoff across Claude Code, Codex, and Antigravity.

### Added

- `/bieber-forge:design` skill with on-demand references for SOLID/DRY/Design Pattern architecture (`docs/architecture.md`), anti-AI-slop UI design systems with a standalone HTML/CSS PO prototype gate (`docs/design-system.md`), and Milestone/Slice roadmapping traced to `REQ-xx` IDs (`docs/roadmap.md`).
- `/bieber-forge:handoff` skill, local git-excluded `.claude/HANDOFF.md` baton (in both shared and personal modes), universal cross-tool Session Boot Protocol in `AGENTS.md` (and excluded `AGENTS.override.md` in personal mode for Codex), non-blocking `PreCompact` mechanical snapshot + `--status` CLI (`templates/hooks/forge-handoff.mjs`), and automatic `SessionStart` handoff digest injection (`<= 1,000` bytes) in `hooks/start.mjs`.
- `skills/work/references/craft.md` (SOLID, pragmatic DRY, Design Patterns), rebuilt `skills/work/references/interface.md` (anti-AI-slop execution checklist, 7 states, visual proof), autonomous Milestone slice loop + PO Milestone Demo Gate in `skills/work/references/contract.md`.
- 6 deterministic factory hygiene checks in `scripts/audit.mjs`: `handoff-tracked`, `handoff-stale`, `handoff-too-long`, `roadmap-req-orphan`, `factory-doc-unlinked`, `work-file-stale`.
- Two-layer `evals-factory/` suite (5 multi-pillar factory cases via `evals/compare.mjs --set factory` + live two-session continuity runner `evals/session-chain.mjs`).

### Changed

- `/bieber-forge:init` upgraded for Product Owner discovery (`REQ-xx` numbering), brownfield baseline deep audit (`M0` stabilization diagnosis), and clean greenfield handoff to `/bieber-forge:design`.
- `bieber-forge:reviewer` upgraded to a 5-dimension independent audit (Goal Fidelity, Safety, Architecture/SOLID/DRY/Patterns, UI/Visual Craft, Proof Integrity).
- `/bieber-forge:release` upgraded with a 5-part Production Readiness Gate and PO Go/No-Go sign-off; `/bieber-forge:learn` and `/bieber-forge:doctor` updated for architecture/UI/factory drift.
- Static session budget remains unchanged (`572 / 600` tokens), medium work `1,446 / 1,500`, large work `3,619 / 6,000`.

## [0.3.0]

The rules are in every session.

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
