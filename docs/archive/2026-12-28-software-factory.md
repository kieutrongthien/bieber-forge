# Bieber Forge Software Factory Implementation Plan

> Archived on 2027-01-01. Done: released in 0.4.0. The boxes below were never ticked and are not open work.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade Bieber Forge from a single-task coding guard into an end-to-end, cross-tool Veteran Software Factory (Claude Code + Codex + Antigravity) with living project artifacts, automated session/compaction handoff, Architecture & Anti-AI-Slop Design stage, SOLID/DRY/pattern craft enforcement, 5-dimension independent review, Production Readiness release gate, factory hygiene auditing, and a two-layer factory eval suite.

**Architecture:** Keep the always-on session footprint lean (`<= 600` static tokens) by storing deep lifecycle playbooks in two new on-demand user-invoked skills (`design`, `handoff`) and routing roadmap/handoff/PO-demo mechanics through `skills/work/references/contract.md`. Persist project truth in portable Markdown artifacts (`docs/project-brief.md`, `docs/architecture.md`, `docs/design-system.md`, `docs/roadmap.md`) and a local git-excluded baton (`.claude/HANDOFF.md`) backed by deterministic zero-dependency Node.js 22 hooks (`hooks/start.mjs`, `templates/hooks/forge-handoff.mjs`) and audit rules (`scripts/audit.mjs`).

**Tech Stack:** Plain Node.js 22+ (ESM `.mjs`, zero npm dependencies), built-in `node:test` + `node:assert/strict`, Claude Code plugin manifest/hooks/skills/agents, cross-platform Windows/macOS/Linux.

**Spec:** [docs/archive/2026-12-28-software-factory-design.md](2026-12-28-software-factory-design.md)

## Global Constraints

- **Node.js 22+, zero dependencies, cross-platform:** All scripts and hooks must run on Linux, macOS, and Windows with built-in Node modules only.
- **Self-contained project hooks:** Files in `templates/hooks/` run in target projects without this plugin installed and may only import `node:*` or `./forge-*.mjs` (never `scripts/`). After modifying `templates/hooks/`, run `node scripts/apply.mjs` if `.claude/hooks/` exists in this repo.
- **Safe plugin hooks:** `hooks/start.mjs` runs in every session of every project, must always exit `0`, must never write into the target project, and must emit **only** `hooks/rules.md` when no active `.claude/HANDOFF.md` exists.
- **Do not reword `hooks/rules.md`:** Its wording was benchmark-measured; leave `hooks/rules.md` untouched.
- **Auto-invocation & token budget (`tests/budget.test.mjs`):** Only `work` auto-invokes; all other skills (`init`, `design`, `handoff`, `release`, `learn`, `doctor`) must have `disable-model-invocation: true`. Static budgets stay `session <= 600`, `medium <= 1,500`, `large <= 6,000`, and `docs/design.md`'s `Now` column must match exact sizes.
- **Zero external plugin references in skills:** No `SKILL.md` may mention competing plugin names (`superpowers`, `ponytail`, `caveman`, `context7`, `claude plugin install`) and `${CLAUDE_PLUGIN_ROOT}` may appear only in `SKILL.md` (reference files use `<plugin>`).
- **Language & Git policy:** Everything in this repository is in English (skills instruct agents to answer in the user's language). Conventional Commits with no `Co-Authored-By` or `Generated with` lines. Never push to or merge into `main`; execute on feature branch `feat/software-factory`.
- **Verification:** `npm run check` (`npm test && npm run validate`) must pass before completion. Never run paid evals (`evals/compare.mjs` / `evals/session-chain.mjs`) without explicit user approval.

## Review Focus

The five failure modes most likely to bite real users—each pinned by an explicit test in its owning task:

1. **Non-Forge / fresh-clone invariance:** A repo without `.claude/HANDOFF.md` must produce zero extra output in `hooks/start.mjs`, zero `dead-reference` errors in `scripts/audit.mjs` even when `AGENTS.md` mentions `.claude/HANDOFF.md`, and zero files written into the repo. (Pinned in Tasks 1, 2, 8.)
2. **Local handoff invisibility to git and `forge-check.mjs`:** Creating or updating `.claude/HANDOFF.md` in `shared` mode—including inside a project subfolder or a path containing spaces and Vietnamese characters—must never dirty `git status`, never trigger a `forge-check.mjs` re-run, and never fail `release`'s clean-tree check. (Pinned in Task 1.)
3. **Corrupted, idle, or oversized handoff/snapshot safety:** A malformed, `State: idle`, or >1,000-byte `.claude/HANDOFF.md`, or corrupted `.git/forge/handoff-snapshot.json`, must never crash `hooks/start.mjs` or `forge-handoff.mjs` (exit `0`, digest strictly capped `<= 1,000` bytes). (Pinned in Tasks 2, 3.)
4. **Personal mode team-file safety (`AGENTS.override.md`):** In `personal` mode, `apply.mjs` must exclude `AGENTS.override.md` only if not already tracked by git, must leave team files untouched, and `audit.mjs`'s `factory-doc-unlinked` check must inspect `CLAUDE.local.md` instead of `AGENTS.md`. (Pinned in Tasks 1, 8.)
5. **Budget & link integrity across all skills:** Adding `design`, `handoff`, `craft.md`, and upgrading `work`/`interface.md`/`reviewer.md` must keep `tests/budget.test.mjs` completely green (all links valid, every reference linked, zero forbidden names, `session <= 600`, `medium <= 1,500`, `large <= 6,000`, `docs/design.md` `Now` synced). (Pinned in Tasks 4, 6, 7.)

---

## File Structure Map

| Phase | Files Created | Files Modified |
| --- | --- | --- |
| **Phase 1: Continuity** | `templates/files/HANDOFF.md`<br>`templates/hooks/forge-handoff.mjs`<br>`skills/handoff/SKILL.md`<br>`tests/forge-handoff.test.mjs` | `scripts/apply.mjs`<br>`hooks/start.mjs`<br>`templates/files/AGENTS.md`<br>`tests/start-hook.test.mjs`<br>`tests/forge.test.mjs` |
| **Phase 2: Design & Init** | `templates/files/architecture.md`<br>`templates/files/design-system.md`<br>`templates/files/roadmap.md`<br>`skills/design/SKILL.md`<br>`skills/design/references/architecture.md`<br>`skills/design/references/ui-craft.md`<br>`skills/design/references/roadmap.md` | `templates/files/project-brief.md`<br>`skills/init/SKILL.md`<br>`skills/init/references/interview.md`<br>`skills/init/references/setup.md` |
| **Phase 3: Work & Verify** | `skills/work/references/craft.md` | `skills/work/SKILL.md`<br>`skills/work/references/contract.md`<br>`skills/work/references/interface.md`<br>`agents/reviewer.md`<br>`docs/design.md` (budget `Now` column) |
| **Phase 4: Release, Audit, Docs & Evals** | `evals-factory/<5 cases>/`<br>`evals/session-chain.mjs`<br>`tests/session-chain.test.mjs` | `skills/release/SKILL.md`<br>`skills/learn/SKILL.md`<br>`skills/doctor/SKILL.md`<br>`scripts/audit.mjs`<br>`evals/compare.mjs`<br>`tests/forge.test.mjs`<br>`tests/compare.test.mjs`<br>`docs/how-it-works.md`<br>`docs/design.md`<br>`docs/customizing.md`<br>`docs/improvement-plan.md`<br>`README.md`<br>`CHANGELOG.md`<br>`.claude-plugin/plugin.json` |

---

## Phase 1 — Cross-Session & Cross-Agent Continuity Foundation

### Task 1: Local Handoff Exclusion, Personal-Mode `AGENTS.override.md` & `PreCompact` Hook Wiring in `apply.mjs`

**Files:**
- Create: `templates/files/HANDOFF.md`
- Create: `templates/hooks/forge-handoff.mjs` (stub/initial implementation expanded in Task 2)
- Modify: `scripts/apply.mjs`
- Modify: `templates/files/AGENTS.md`
- Test: `tests/forge.test.mjs`

**Interfaces:**
- Consumes: `exclude(dir, personal, dry)` and `setHooks(settings, wanted)` in `scripts/apply.mjs`; `forge-common.mjs` helpers (`readInput`, `projectRoot`, `locate`, `readConfig`, `stateStore`, `git`, `fingerprint`).
- Produces:
  - `scripts/apply.mjs`: excludes `/${prefix}.claude/HANDOFF.md` in `shared` mode and `/${prefix}.claude/`, `/${prefix}CLAUDE.local.md`, plus `/${prefix}AGENTS.override.md` (only when not tracked by git) in `personal` mode; copies `forge-handoff.mjs` into `.claude/hooks/`; registers `PreCompact` hook running `forge-handoff.mjs --precompact` (unless `--no-handoff-hook` or `forge.handoff === false`); preserves idempotency and personal-mode team-hook deferral.
  - `templates/files/HANDOFF.md`: <= 80-line structured baton template with `Updated`, `State`, `Milestone & Slice`, `Git`, `Check Status`, `Done in this Slice`, `Exact Next Step`, `Decisions & Constraints`, `Dead Ends Tried`, `Open PO Questions / Blockers`.
  - `templates/files/AGENTS.md`: adds 3-line Session Boot & Handoff Protocol referencing `.claude/HANDOFF.md` in inline code and preserves clean `audit.mjs` on fresh setup.

- [ ] **Step 1: Create feature branch `feat/software-factory` before any code changes**

Run: `git checkout -b feat/software-factory`
Expected: Switched to a new branch `feat/software-factory`

- [ ] **Step 2: Write failing tests in `tests/forge.test.mjs`**

Add three tests to `tests/forge.test.mjs`:
1. `test("apply excludes .claude/HANDOFF.md in shared mode so updating it never dirties git or re-runs checks")`:
   - Create a repo with a subfolder `"app [x]/a.js"` (testing subfolder + spaces/special chars via `temp()` which already has spaces + Vietnamese `"thử"`).
   - Run `apply(dir, "--mode", "shared", "--check", "true")`, commit tracked files, start a `session(dir)` and run `stop()` to record passing fingerprint.
   - Write `.claude/HANDOFF.md` with sample content.
   - Assert `status(dir) === ""` (git stays clean), `session.stop()` runs 0 extra check runs, and `.claude/settings.json` contains a `PreCompact` hook pointing to `forge-handoff.mjs` with `--precompact`.
2. `test("apply in personal mode excludes untracked AGENTS.override.md but leaves a tracked team AGENTS.override.md alone")`:
   - Repo A (untracked): `apply(dir, "--mode", "personal", "--prepare")`; write `AGENTS.override.md` and `.claude/HANDOFF.md`; assert `status(dir) === ""`.
   - Repo B (tracked `AGENTS.override.md` committed): `apply(dir, "--mode", "personal", "--prepare")`; assert `.git/info/exclude` does NOT list `AGENTS.override.md`.
3. `test("apply copies forge-handoff.mjs and respects --handoff off")`:
   - `apply(dir, "--mode", "shared", "--check", "true", "--handoff", "off")`; assert `forge.json` has `handoff: false` and `settings.json` has no `PreCompact` hook for `forge-handoff.mjs`.

- [ ] **Step 3: Run `tests/forge.test.mjs` to confirm new tests fail**

Run: `node --test tests/forge.test.mjs`
Expected: FAIL on the 3 newly added tests.

- [ ] **Step 4: Create `templates/files/HANDOFF.md`, update `templates/files/AGENTS.md`, create initial `templates/hooks/forge-handoff.mjs`, and update `scripts/apply.mjs`**

- `templates/files/HANDOFF.md`: structured Markdown template (`<= 60` lines) with fields: `Updated:`, `State: active | blocked | milestone_demo | idle`, `Milestone:`, `Slice:`, `Requirements:`, `Branch:`, `Last Verified Commit:`, `Check Status:`, `## Done in this Slice`, `## Exact Next Step`, `## Decisions & Constraints`, `## Dead Ends Tried`, `## Open PO Questions / Blockers`.
- `templates/files/AGENTS.md`: add `## Session boot` right after the 1-line intro instructing any agent (Claude Code, Codex, Antigravity) to read `.claude/HANDOFF.md` first if it exists, verify `git status` and recent commits, resume from `Exact Next Step`, and update `.claude/HANDOFF.md` before stopping or switching tools. Keep total lines under 70.
- `scripts/apply.mjs`:
  - Add `"forge-handoff.mjs"` to `HOOKS` and extend `isOurs` regex to `/\/\.claude\/hooks\/forge-(check|format|handoff)\.mjs$/`.
  - Add `--handoff` CLI option (`"on"` | `"off"` -> sets `forge.handoff = false` when `"off"`, deletes/true when `"on"`).
  - In `exclude(dir, personal, dry)`: in `shared` mode, write `/${prefix}.claude/HANDOFF.md` inside the `BEGIN..END` block (updating comment to `# bieber-forge: local files, not shared`); in `personal` mode, write `/${prefix}.claude/`, `/${prefix}CLAUDE.local.md`, plus `/${prefix}AGENTS.override.md` only when `git(dir, "ls-files", "--error-unmatch", "--", "AGENTS.override.md") === null`.
  - In `wanted` hooks: push `["PreCompact", null, hook("forge-handoff.mjs", 30, "--precompact")]` when `active.handoff !== false`.
- `templates/hooks/forge-handoff.mjs`: minimal valid zero-dep ESM script importing only `node:*` and `./forge-common.mjs` (full behavior implemented & tested in Task 2).

- [ ] **Step 5: Run tests to verify pass**

Run: `node --test tests/forge.test.mjs`
Expected: PASS (all existing + 3 new tests green, including `"the hooks need nothing from this plugin"` and `"an answered brief has no open question left"`).

- [ ] **Step 6: Commit**

```sh
git add templates/files/HANDOFF.md templates/files/AGENTS.md templates/hooks/forge-handoff.mjs scripts/apply.mjs tests/forge.test.mjs
git commit -m "feat(handoff): exclude local handoff baton and wire PreCompact hook in apply"
```

---

### Task 2: Deterministic `templates/hooks/forge-handoff.mjs` (`--precompact` & `--status`)

**Files:**
- Modify: `templates/hooks/forge-handoff.mjs`
- Create: `tests/forge-handoff.test.mjs`

**Interfaces:**
- Consumes: `readInput`, `projectRoot`, `locate`, `readConfig`, `stateStore`, `git` from `./forge-common.mjs`.
- Produces:
  - CLI modes of `templates/hooks/forge-handoff.mjs`:
    - `--precompact`: Reads stdin JSON (`cwd`, `session_id`), computes branch, `git status --short` (capped 20 lines), `git diff --stat`, last commit (`git log -1 --oneline`), last check state from `stateStore(root, place)`, and staleness (`stale: boolean`, `changedSinceHandoff: string[]` comparing modified/untracked files' mtimes against `.claude/HANDOFF.md` mtime). Writes snapshot atomically to `handoff-snapshot.json` inside `stateStore`'s folder (`.git/forge/<key>.handoff.json` or temp dir outside git — never into the repo!). Always exits `0` on any error.
    - `--status` (optional `--json`): Prints a concise human-readable Markdown (or JSON) combined status snapshot of `.claude/HANDOFF.md` + live git status + last check state, usable from Claude Code, Codex, Antigravity, or terminal. Exits `0`.
  - Exported pure helper `snapshotPath(root, place)` or shared naming convention (`<key>.handoff.json` inside `.git/forge/` or temp dir) that Task 3 (`hooks/start.mjs`) reads.

- [ ] **Step 1: Write failing tests in `tests/forge-handoff.test.mjs`**

Write 5 tests:
1. `test("forge-handoff --precompact writes mechanical snapshot outside repo and marks stale when code changed after HANDOFF.md")`:
   - Create guarded repo, write `.claude/HANDOFF.md` with mtime in the past (e.g., `utimesSync` -10s), edit `a.js`.
   - Run `forge-handoff.mjs --precompact`.
   - Assert exit `0`, `git status` shows only `a.js` (no snapshot file inside repo), snapshot file exists in `.git/forge/` with `stale: true`, `dirty` containing `a.js`, and `branch: "main"`.
2. `test("forge-handoff --precompact marks stale: false when HANDOFF.md is newer than code changes")`:
   - Edit `a.js`, then write `.claude/HANDOFF.md` with mtime +10s.
   - Run `--precompact`; assert `stale: false`.
3. `test("forge-handoff --status prints combined Markdown summary and --status --json prints structured JSON")`:
   - With active `.claude/HANDOFF.md`, run `--status` and `--status --json`.
   - Assert JSON contains `{ state: "active", slice, branch, dirty, stale, check }`.
4. `test("forge-handoff survives non-git folder, missing HANDOFF.md, and malformed stdin with exit 0")`:
   - Run `--precompact` and `--status` in a `{ repo: false }` folder with `{broken` stdin; assert exit `0`.
5. `test("forge-handoff imports nothing outside node: and ./forge-common.mjs")` (already covered by `forge.test.mjs`, verify explicitly).

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test tests/forge-handoff.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement `templates/hooks/forge-handoff.mjs`**

Implement `--precompact` and `--status` (`--json`) cleanly with atomic write (`temp` + `renameSync`), wrapping all I/O in `try/catch` so `--precompact` always exits `0` and never blocks compaction. Use the same SHA-1 `<key>` computation as `stateStore` in `forge-common.mjs` (adding a tiny exported `snapshotStore(root, place)` helper in `templates/hooks/forge-common.mjs` so both `forge-handoff.mjs` and `hooks/start.mjs` share one source of truth!).

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test tests/forge-handoff.test.mjs tests/forge.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```sh
git add templates/hooks/forge-common.mjs templates/hooks/forge-handoff.mjs tests/forge-handoff.test.mjs
git commit -m "feat(handoff): implement PreCompact mechanical snapshot and status CLI"
```

---

### Task 3: Automatic Dynamic Handoff Injection in `hooks/start.mjs` & `/bieber-forge:handoff` Skill

**Files:**
- Modify: `hooks/start.mjs`
- Create: `skills/handoff/SKILL.md`
- Modify: `tests/start-hook.test.mjs`

**Interfaces:**
- Consumes: `readConfig`, `readInput`, `locate`, `projectRoot`, `snapshotStore` from `../templates/hooks/forge-common.mjs`; `.claude/HANDOFF.md`.
- Produces:
  - `hooks/start.mjs`: keeps `rules.md` untouched; when `config.handoff !== false` and `.claude/HANDOFF.md` exists with `State:` not `idle`, appends a deterministic compact digest (`<= 1,000` bytes) after `rules.md`, including a `[STALE HANDOFF]` line listing dirty files when `snapshotStore(root, place).read()` reports `stale: true` (especially on `source === "compact"`). Still exits `0` on any error and writes nothing to repo.
  - `skills/handoff/SKILL.md`: `disable-model-invocation: true` skill for creating/updating `.claude/HANDOFF.md` (and `status` mode via `node .claude/hooks/forge-handoff.mjs --status`), capped `<= 80` lines, cross-tool friendly (Claude Code / Codex / Antigravity).

- [ ] **Step 1: Write failing tests in `tests/start-hook.test.mjs`**

Add 5 tests to `tests/start-hook.test.mjs`:
1. `test("start hook: appends compact handoff digest only when .claude/HANDOFF.md is active, capped at 1,000 bytes")`:
   - Put a 3,000-byte active `.claude/HANDOFF.md` (`State: active`, `Milestone: M1`, `Slice: S1.2`, `## Exact Next Step\nImplement payment adapter`).
   - Run `start(dir)`.
   - Assert `additionalContext.startsWith(rules)`, extra suffix after `rules` is `> 0` and `<= 1000` bytes, includes `S1.2` and `Implement payment adapter`, and `git status` is empty.
2. `test("start hook: skips handoff injection when State is idle or handoff is disabled in forge.json")`:
   - `State: idle` -> `additionalContext === rules`.
   - `State: active` + `.claude/forge.json: {"handoff": false}` -> `additionalContext === rules`.
3. `test("start hook: includes [STALE HANDOFF] notice on compact when snapshot reports newer dirty files")`:
   - Write active `.claude/HANDOFF.md` (older mtime), modify `a.js`, run `forge-handoff.mjs --precompact`, then run `start(dir, { input: JSON.stringify({ session_id: "s", cwd: dir, source: "compact" }) })`.
   - Assert `additionalContext` contains `[STALE HANDOFF]` and `a.js`, still within `<= 1000` bytes overhead.
4. `test("start hook: survives corrupted HANDOFF.md or corrupted snapshot file without crashing")`:
   - Corrupt `.git/forge/*.handoff.json` with `{bad json`; run `start(dir)` -> exit `0`, still returns `rules` + digest.
5. Verify existing test `"every session gets the rules, and nothing is written into the project"` continues to assert exact equality `additionalContext === rules` when no `.claude/HANDOFF.md` exists!

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test tests/start-hook.test.mjs`
Expected: FAIL on the 4 new tests.

- [ ] **Step 3: Implement dynamic handoff digest in `hooks/start.mjs` and create `skills/handoff/SKILL.md`**

- `hooks/start.mjs`:
  - Read `rules.md` unchanged.
  - Only if `config.handoff !== false`, read `.claude/HANDOFF.md` from `root = projectRoot(input.cwd)`.
  - Parse `State:` line (`/^State:\s*(\S+)/mi`). Skip if missing or `idle`.
  - Build compact digest extracting key metadata (`State`, `Milestone`, `Slice`, `Check Status`, `Exact Next Step`, `Dead Ends Tried`, `Open PO Questions / Blockers`), append `[STALE HANDOFF] Modified since handoff: ...` if snapshot reports `stale: true`, and hard-truncate digest safely on UTF-8 boundary so `Buffer.byteLength(digest) <= 1000`.
- `skills/handoff/SKILL.md`:
  - Frontmatter: `name: handoff`, `description: Save or inspect the cross-session and cross-agent handoff baton (.claude/HANDOFF.md) so another session or coding tool can resume immediately.`, `disable-model-invocation: true`, `argument-hint: "[status | note for the next session]"`.
  - Procedure: handle `status` (run `node .claude/hooks/forge-handoff.mjs --status` if installed, else inspect git + `.claude/HANDOFF.md` + roadmap); default mode gathers git branch/diff/last commit, check status, active `roadmap.md`/`work` slice, dead ends tried, and overwrites `.claude/HANDOFF.md` from `${CLAUDE_PLUGIN_ROOT}/templates/files/HANDOFF.md` keeping it `<= 80` lines; ends with 5-line PO summary confirming readiness for Claude Code, Codex, or Antigravity.

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test tests/start-hook.test.mjs tests/budget.test.mjs`
Expected: PASS (all start-hook tests green AND `tests/budget.test.mjs` green at `<= 600` static tokens!).

- [ ] **Step 5: Commit**

```sh
git add hooks/start.mjs skills/handoff/SKILL.md tests/start-hook.test.mjs
git commit -m "feat(handoff): inject active handoff digest on SessionStart and add handoff skill"
```

---

## Phase 2 — Architecture, UI Design System & Roadmap (`/bieber-forge:design` + `init` Upgrade)

### Task 4: Factory Living Artifact Templates & `/bieber-forge:design` Skill

**Files:**
- Modify: `templates/files/project-brief.md`
- Create: `templates/files/architecture.md`
- Create: `templates/files/design-system.md`
- Create: `templates/files/roadmap.md`
- Create: `skills/design/SKILL.md`
- Create: `skills/design/references/architecture.md`
- Create: `skills/design/references/ui-craft.md`
- Create: `skills/design/references/roadmap.md`
- Test: `tests/budget.test.mjs`, `tests/forge.test.mjs`

**Interfaces:**
- Consumes: `docs/project-brief.md` (or `.claude/project-brief.md`) with `Status: confirmed` and `REQ-xx` numbered requirements.
- Produces:
  - `templates/files/project-brief.md`: upgrades `First version` / `Success checks` to include explicit `REQ-01`, `REQ-02`, ... requirement table and keeps `Technology` focused on PO-fixed constraints (leaving stack architecture/patterns to `design`). Still passes `tests/forge.test.mjs` template test (`> 10` `[OPEN]` markers, zero findings when filled).
  - `templates/files/architecture.md`: System context, layer boundaries & dependency direction (SOLID), pragmatic DRY rules, Design Patterns table (Pattern | Problem | Where | Exemplar Path), data model & API contracts, Brownfield current-vs-target section, ADR log (`ADR-01`).
  - `templates/files/design-system.md`: Aesthetic direction & domain fit, Signature Anchor, Typography pairing & scale, Semantic Color Palette (4–6 named tokens), Spatial Rhythm & Layout rules, Motion & 7 Interactive States, Accessibility Floor, **Anti-AI-Slop Ban List**, PO Prototype reference (`docs/prototypes/key-screen.html`, status approved).
  - `templates/files/roadmap.md`: Milestones (`M0` Stabilization for brownfield, `M1` Core MVP, ..., `Mn` Launch Hardening), ordered vertical Slices (`S1.1`, `S1.2`, ...) with `Status`, `REQ` IDs, Dependencies, Risk, and PO Demo Criteria, plus Requirement Coverage Matrix.
  - `skills/design/SKILL.md` (`disable-model-invocation: true`) linking all 3 references (`references/architecture.md`, `references/ui-craft.md`, `references/roadmap.md`).

- [ ] **Step 1: Add template smoke test in `tests/forge.test.mjs`**

Add `test("factory templates exist, are valid markdown, and have no broken placeholders when filled")`:
- Assert `templates/files/architecture.md`, `design-system.md`, `roadmap.md`, and `HANDOFF.md` exist and are non-empty.
- Assert `templates/files/project-brief.md` includes `REQ-01` format guidance and still passes the existing answered-brief zero-findings test.

- [ ] **Step 2: Run test to verify failure**

Run: `node --test tests/forge.test.mjs`
Expected: FAIL (new templates do not exist yet).

- [ ] **Step 3: Create the 3 templates, update `project-brief.md`, and author `skills/design/SKILL.md` + its 3 references**

- Write `templates/files/architecture.md`, `templates/files/design-system.md`, `templates/files/roadmap.md`, and update `templates/files/project-brief.md`.
- Write `skills/design/SKILL.md` (`disable-model-invocation: true`, uses `${CLAUDE_PLUGIN_ROOT}`, talks in PO's language, enforces Prerequisite Gate on confirmed brief, runs Architecture -> UI Design System + standalone interactive HTML/CSS prototype `docs/prototypes/key-screen.html` for PO visual sign-off -> Roadmap with `REQ-xx` coverage check -> updates `AGENTS.md` / `CLAUDE.local.md` links -> initializes `.claude/HANDOFF.md` at `S1.1` / `M0.1` -> waits for PO approval).
- Write `skills/design/references/architecture.md` (SOLID, pragmatic DRY / Rule of Three, intentional Design Patterns, ADRs, brownfield target-vs-current boundaries — using `<plugin>` never `${CLAUDE_PLUGIN_ROOT}`).
- Write `skills/design/references/ui-craft.md` (distilled native Anti-AI-Slop playbook: intentional aesthetic direction, signature anchor, expressive typography pairing, tightly constrained 4–6 semantic color tokens, asymmetric/purposeful spatial composition, deliberate motion with `prefers-reduced-motion`, all 7 states, WCAG AA floor, standalone HTML/CSS PO prototype workflow).
- Write `skills/design/references/roadmap.md` (Milestone `M0` brownfield stabilization, greenfield `S1.1` scaffold + `--check` hook proof, vertical slicing, `REQ-xx` coverage verification, PO Demo Criteria).
- Verify zero forbidden competitor plugin names anywhere in `skills/design/`.

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test tests/forge.test.mjs tests/budget.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```sh
git add templates/files/project-brief.md templates/files/architecture.md templates/files/design-system.md templates/files/roadmap.md skills/design/ tests/forge.test.mjs
git commit -m "feat(design): add architecture, design-system, roadmap templates and design skill"
```

---

### Task 5: Upgrade `/bieber-forge:init` for PO-Native Discovery, Brownfield Deep Audit & Clean `design` Handoff

**Files:**
- Modify: `skills/init/SKILL.md`
- Modify: `skills/init/references/interview.md`
- Modify: `skills/init/references/setup.md`
- Test: `tests/budget.test.mjs`

**Interfaces:**
- Consumes: `scripts/scan.mjs`, `scripts/apply.mjs`, `scripts/audit.mjs`, `templates/files/project-brief.md`, `templates/files/AGENTS.md`.
- Produces:
  - `skills/init/SKILL.md`:
    - Stage 1 (Brownfield Deep Audit): besides `scan.mjs`, diagnoses real build/test failures, coupling hotspots, duplicated domain logic, and missing safety nets in PO terms, flagging whether `M0` Stabilization is needed.
    - Stage 6 & 7: greenfield installs hooks with `check: null`, runs `audit.mjs` to 0 errors, and routes cleanly to `/bieber-forge:design` (keeping fast-track "First version" only for tiny single-purpose scripts); brownfield wires `--check`, proves `forge-check.mjs` fires, and routes to `/bieber-forge:design`.
    - Stage 9 Hand over: presents next step `/bieber-forge:design` and explains `/bieber-forge:handoff` for Claude Code / Codex / Antigravity switching.
  - `skills/init/references/interview.md`: PO-native questioning (captures `REQ-01`, `REQ-02`, ... numbered requirements and PO-fixed tech constraints; defers detailed framework/pattern design to `/bieber-forge:design`).
  - `skills/init/references/setup.md`: documents `AGENTS.override.md` in personal mode for Codex alongside `CLAUDE.local.md` (and notes Antigravity personal-mode manual pointer to `.claude/HANDOFF.md`), documents `.claude/HANDOFF.md` local exclusion, and documents linking `architecture.md` / `design-system.md` / `roadmap.md` once `design` creates them.

- [ ] **Step 1: Edit `skills/init/SKILL.md`, `skills/init/references/interview.md`, and `skills/init/references/setup.md`**

Apply the upgrades above while verifying zero broken relative links, zero `${CLAUDE_PLUGIN_ROOT}` in reference files (`<plugin>` only), and zero forbidden plugin names.

- [ ] **Step 2: Run budget & plugin validation tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 3: Commit**

```sh
git add skills/init/SKILL.md skills/init/references/interview.md skills/init/references/setup.md
git commit -m "feat(init): upgrade init for PO discovery, brownfield audit, and design handoff"
```

---

## Phase 3 — Veteran Execution, Craft & Independent Verification (`work` + `reviewer`)

### Task 6: Add `craft.md`, Rebuild `interface.md`, Upgrade `contract.md` & `work/SKILL.md` Within Strict Token Budgets

**Files:**
- Create: `skills/work/references/craft.md`
- Modify: `skills/work/references/interface.md`
- Modify: `skills/work/references/contract.md`
- Modify: `skills/work/SKILL.md`
- Modify: `docs/design.md` (sync `Now` column of Token budget table)
- Test: `tests/budget.test.mjs`

**Interfaces:**
- Consumes: `docs/project-brief.md` (`REQ-xx`), `docs/architecture.md`, `docs/design-system.md`, `docs/roadmap.md`, `.claude/HANDOFF.md`.
- Produces:
  - `skills/work/references/craft.md` (`<= 360` tokens): sharp execution checklist for SOLID layer boundaries, single responsibility, pragmatic DRY (Rule of Three + single domain truth), documented Design Patterns, ADR updates, and zero half-migrated state.
  - `skills/work/references/interface.md` (`<= 380` tokens): rebuilt execution checklist anchored to `docs/design-system.md` (token consumption, Anti-AI-Slop audit, all 7 interactive states, keyboard/WCAG AA accessibility, mandatory desktop+mobile visual screenshot + console verification).
  - `skills/work/references/contract.md`: upgraded Factory Slice Protocol:
    - Roadmap-authorized autonomous execution (resumes `.claude/HANDOFF.md` or picks next `todo` Slice from `roadmap.md`; derives `docs/work/<slice>.md` checks with `REQ-xx` citations; executes autonomously slice-by-slice through the Milestone, stopping only for `[OPEN]` product ambiguity, Red Zone / irreversible approval, hard blockers, or Milestone PO Demo Gate). Ad-hoc Large tasks keep draft-and-approve gate.
    - Greenfield `S1.1` check-hook wiring & proof reminder.
    - Continuous `.claude/HANDOFF.md` maintenance (start of slice, each green sub-slice, dead ends after 2 failed attempts, completion).
    - **Milestone PO Demo Gate** when the last Slice of a Milestone finishes (REQ coverage table, how to try it, visual proof, known limits; waits for PO sign-off before next Milestone).
  - `skills/work/SKILL.md` (`<= 1,115` tokens): adds `craft.md` row to the reference table and updates the `contract.md` trigger row to include `roadmap.md` and `.claude/HANDOFF.md`, trimming ~15–20 tokens of redundancy so `work + max(non-contract ref) <= 1,500` stays green!

- [ ] **Step 1: Write `skills/work/references/craft.md`, rebuild `skills/work/references/interface.md`, upgrade `skills/work/references/contract.md`, and update `skills/work/SKILL.md`**

Keep each non-contract reference `<= 380` tokens and `work/SKILL.md` `<= 1,118` tokens so `medium <= 1,500` and `large <= 6,000`.

- [ ] **Step 2: Measure exact token counts and update the `Now` column of `docs/design.md`**

Run: `node --test tests/budget.test.mjs`
If `Now` column differs, copy exact measured numbers into `docs/design.md` and re-run.
Expected: PASS (`session <= 600`, `medium <= 1,500`, `large <= 6,000`, every reference linked, zero forbidden plugin names).

- [ ] **Step 3: Commit**

```sh
git add skills/work/SKILL.md skills/work/references/craft.md skills/work/references/interface.md skills/work/references/contract.md docs/design.md
git commit -m "feat(work): add craft checklist, anti-AI-slop UI checklist, and autonomous roadmap slice loop"
```

---

### Task 7: Upgrade `agents/reviewer.md` to 5-Dimension Independent Verification

**Files:**
- Modify: `agents/reviewer.md`
- Modify: `docs/design.md` (if frontmatter token count changed)
- Test: `tests/budget.test.mjs`

**Interfaces:**
- Consumes: `AGENTS.md`, `project-brief.md` (`REQ-xx`), `architecture.md`, `design-system.md`, `roadmap.md`, active `work` file, `git diff`.
- Produces:
  - `agents/reviewer.md`: preserves concise frontmatter description (so `session <= 600` stays intact) and upgrades body to audit in strict priority order:
    1. **Goal Fidelity & Traceability** (`REQ-xx` and acceptance checks genuinely met, no weakened check text, no unrequested scope).
    2. **Wrong or Unsafe** (money, per-object permissions, idempotency/concurrency, untrusted input, secrets, external failure handling).
    3. **Architecture & Craft (SOLID / DRY / Patterns)** (layer boundary leaks, god-functions, duplicated domain truth, pattern violations, patchwork, half-migrated state).
    4. **UI & Visual Craft** (only when UI files changed: `design-system.md` tokens, anti-AI-slop, 7 states, accessibility, visual proof check).
    5. **Not Provable** (missing/tautological tests, weakened checks/types).

- [ ] **Step 1: Update `agents/reviewer.md`**

Update body cleanly; keep frontmatter `description` <= current length.

- [ ] **Step 2: Verify `tests/budget.test.mjs`**

Run: `node --test tests/budget.test.mjs`
Expected: PASS.

- [ ] **Step 3: Commit**

```sh
git add agents/reviewer.md docs/design.md
git commit -m "feat(reviewer): upgrade independent reviewer to 5-dimension goal, safety, craft, and UI audit"
```

---

## Phase 4 — Production Readiness, Factory Hygiene, Documentation & Factory Evals

### Task 8: Deterministic Factory Hygiene Checks in `scripts/audit.mjs` & Optional `.claude/HANDOFF.md` Support

**Files:**
- Modify: `scripts/audit.mjs`
- Test: `tests/forge.test.mjs`

**Interfaces:**
- Consumes: `audit(dir)` in `scripts/audit.mjs`, `project-brief.md`, `architecture.md`, `design-system.md`, `roadmap.md`, `.claude/HANDOFF.md`, `docs/work/` or `.claude/work/`.
- Produces:
  - `deadReferences()` skips `.claude/HANDOFF.md` when absent (never raises `dead-reference` on fresh clones where `AGENTS.md` mentions `.claude/HANDOFF.md`).
  - Five new deterministic warnings in `audit(dir)`:
    1. `handoff-too-long`: `.claude/HANDOFF.md` has `> 100` lines.
    2. `handoff-stale`: `.claude/HANDOFF.md` has `State: active` and either its `Slice:` is already marked `done` in `roadmap.md` OR tracked code files are newer than `.claude/HANDOFF.md` with dirty git changes.
    3. `roadmap-req-orphan`: `project-brief.md` defines `REQ-\d+` IDs and `roadmap.md` exists, yet one or more `REQ-xx` IDs are absent from `roadmap.md`.
    4. `factory-doc-unlinked`: `architecture.md`, `design-system.md`, or `roadmap.md` exists on disk (in `docs/` for shared mode, `.claude/` for personal mode) but is not referenced in the active instruction file (`AGENTS.md` in shared mode, `CLAUDE.local.md` in personal mode).
    5. `work-file-stale`: a file in `docs/work/` (or `.claude/work/`) has `Status: done` or matches a Slice already marked `done` in `roadmap.md`.

- [ ] **Step 1: Write failing tests in `tests/forge.test.mjs`**

Add 4 tests:
1. `test("audit: mentioning .claude/HANDOFF.md in AGENTS.md is never a dead-reference when absent")`:
   - Create shared project with `AGENTS.md` mentioning `` `.claude/HANDOFF.md` ``, no `.claude/HANDOFF.md` on disk -> assert `dead-reference` is NOT in `codes(dir)`.
2. `test("audit: reports handoff-too-long and handoff-stale accurately")`:
   - 105-line `.claude/HANDOFF.md` -> `handoff-too-long`.
   - Active `.claude/HANDOFF.md` pointing to `Slice: S1.1` when `docs/roadmap.md` marks `S1.1` `done` -> `handoff-stale`.
   - `State: idle` -> no `handoff-stale`.
3. `test("audit: reports roadmap-req-orphan and work-file-stale")`:
   - `docs/project-brief.md` with `REQ-01` and `REQ-02`, `docs/roadmap.md` mentioning only `REQ-01` -> `roadmap-req-orphan` naming `REQ-02`.
   - `docs/work/s1-1.md` with `Status: done` -> `work-file-stale`.
4. `test("audit: factory-doc-unlinked checks AGENTS.md in shared mode and CLAUDE.local.md in personal mode")`:
   - Shared mode with unlinked `docs/architecture.md` -> `factory-doc-unlinked`; link it in `AGENTS.md` -> warning clears.
   - Personal mode with `.claude/architecture.md` linked in `CLAUDE.local.md` (not `AGENTS.md`) -> no `factory-doc-unlinked`; unlink from `CLAUDE.local.md` -> `factory-doc-unlinked`.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test tests/forge.test.mjs`
Expected: FAIL on the 4 new tests.

- [ ] **Step 3: Implement the 5 factory checks and optional `.claude/HANDOFF.md` rule in `scripts/audit.mjs`**

Implement cleanly using existing `readText`, `exists`, `git`, `forgeConfig` helpers (read-only, never printing secret values).

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test tests/forge.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```sh
git add scripts/audit.mjs tests/forge.test.mjs
git commit -m "feat(audit): add factory hygiene checks for handoff, roadmap, work files, and unlinked docs"
```

---

### Task 9: Upgrade `/bieber-forge:release`, `/bieber-forge:learn`, `/bieber-forge:doctor` & Project Documentation

**Files:**
- Modify: `skills/release/SKILL.md`
- Modify: `skills/learn/SKILL.md`
- Modify: `skills/doctor/SKILL.md`
- Modify: `docs/how-it-works.md`
- Modify: `docs/design.md`
- Modify: `docs/customizing.md`
- Modify: `docs/improvement-plan.md`
- Modify: `README.md`
- Modify: `CHANGELOG.md`
- Modify: `.claude-plugin/plugin.json` (bump version to `0.4.0`)

**Interfaces:**
- Consumes: `audit.mjs` new warning codes, all 7 skills, `templates/hooks/forge-handoff.mjs`.
- Produces:
  - `skills/release/SKILL.md`: 5-part Production Readiness Gate (Goal/Roadmap + clean `.claude/HANDOFF.md`, Quality/Security/`audit.mjs`, Env/Migration expand-migrate-contract, Observability/Rollback, PO Go/No-Go Sign-Off) + preserved Incident Response.
  - `skills/learn/SKILL.md`: includes architecture/SOLID, goal-drift, and UI design-system mistakes in its guard hierarchy.
  - `skills/doctor/SKILL.md`: audits and offers repairs for factory drift (`handoff-stale`, `handoff-too-long`, `roadmap-req-orphan`, `factory-doc-unlinked`, `work-file-stale`, outdated `forge-handoff.mjs`).
  - Updated `docs/how-it-works.md`, `docs/design.md`, `docs/customizing.md`, `docs/improvement-plan.md`, `README.md`, `CHANGELOG.md` (under `[Unreleased]` / `0.4.0`), and `.claude-plugin/plugin.json` (`0.4.0`).

- [ ] **Step 1: Upgrade `skills/release/SKILL.md`, `skills/learn/SKILL.md`, and `skills/doctor/SKILL.md`**

Keep each skill concise, PO-friendly, `disable-model-invocation: true`, zero competitor names.

- [ ] **Step 2: Update documentation and version (`0.4.0`)**

Update `docs/how-it-works.md` (all 6 stages, living artifacts, cross-tool boot protocol, `PreCompact` hook, new audit codes), `docs/design.md` (Software Factory decisions & synced budget `Now` table), `docs/customizing.md`, `docs/improvement-plan.md`, `README.md`, `CHANGELOG.md`, and `.claude-plugin/plugin.json`.

- [ ] **Step 3: Run full test suite**

Run: `npm test`
Expected: PASS.

- [ ] **Step 4: Commit**

```sh
git add skills/release/SKILL.md skills/learn/SKILL.md skills/doctor/SKILL.md docs/how-it-works.md docs/design.md docs/customizing.md docs/improvement-plan.md README.md CHANGELOG.md .claude-plugin/plugin.json
git commit -m "feat(release,learn,doctor): add production readiness gate, factory hygiene, and v0.4 docs"
```

---

### Task 10: Two-Layer Factory Eval Suite (`evals-factory/` + `evals/compare.mjs` `--set factory` + `evals/session-chain.mjs`)

**Files:**
- Modify: `evals/compare.mjs` (add `factory` set pointing to `evals-factory/`)
- Create: `evals/session-chain.mjs` (Layer 2 live two-session continuity runner)
- Create: `evals-factory/handoff-resume-slice/` (`case.yaml`, `fixture.sh`, `prompt.md`, `graders/*.md`)
- Create: `evals-factory/goal-fidelity-reqs/` (`case.yaml`, `fixture.sh`, `prompt.md`, `graders/*.md`)
- Create: `evals-factory/architecture-solid-strategy/` (`case.yaml`, `fixture.sh`, `prompt.md`, `graders/*.md`)
- Create: `evals-factory/brownfield-stabilize-slice/` (`case.yaml`, `fixture.sh`, `prompt.md`, `graders/*.md`)
- Create: `evals-factory/ui-craft-design-system/` (`case.yaml`, `fixture.sh`, `prompt.md`, `graders/*.md`)
- Modify: `tests/compare.test.mjs`
- Create: `tests/session-chain.test.mjs`

**Interfaces:**
- Consumes: `casesOf`, `overlayPlugin`, `summarize`, `discard` from `evals/compare.mjs`.
- Produces:
  - `evals/compare.mjs`: `SETS` includes `factory: path.join(HERE, "..", "evals-factory")`, so `casesOf("factory")` lists the 5 new factory cases without polluting default `--set dev`.
  - `evals/session-chain.mjs`: exports `chainSpec(caseDir)` (reads `session1.md` + `session2.md` or falls back to `prompt.md` + `handoff-prompt.md`) and `buildChainCommand(...)`, orchestrating Session 1 -> persisted workspace -> Session 2 fresh session via `claude` CLI with `--max-usd` cap and JSON summary output compatible with `compare.mjs --show`. (Zero paid runs executed by tests—unit tests verify orchestration logic with a fake CLI stub!)
  - Five realistic, self-contained fixtures in `evals-factory/` covering all 5 factory pillars from Section 6 of the spec.

- [ ] **Step 1: Write failing tests in `tests/compare.test.mjs` and `tests/session-chain.test.mjs`**

1. In `tests/compare.test.mjs`:
   - `test("benchmark: the factory cases are a set of their own with valid case.yaml, fixture.sh, prompt.md, and graders")`:
     - Assert `casesOf("factory").cases.length >= 5`, each case has `case.yaml`, `fixture.sh`, `prompt.md`, and at least 3 grader `.md` files, and none appear in `casesOf("dev").cases`.
2. In `tests/session-chain.test.mjs`:
   - `test("session-chain: executes session 1 then session 2 in the same workspace with a stub runner and aggregates cost and checks")`:
     - Run `runChain` with a mock runner function (no network/API call!) simulating Session 1 writing `.claude/HANDOFF.md` and `part1.js`, and Session 2 reading `.claude/HANDOFF.md` and writing `part2.js`.
     - Assert Session 2 receives the workspace created by Session 1, combined cost sums both sessions, and cleanup discards temp folder cleanly.

- [ ] **Step 2: Run tests to verify failure**

Run: `node --test tests/compare.test.mjs tests/session-chain.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Update `evals/compare.mjs`, create `evals/session-chain.mjs`, and create the 5 `evals-factory/` cases**

- Add `factory` to `SETS` in `evals/compare.mjs` and exclude `evals-factory` in `overlayPlugin`'s skip regex so eval fixtures are never copied into overlay plugins!
- Implement `evals/session-chain.mjs` cleanly (pure Node 22 ESM, exported testable `runChain` + CLI entrypoint).
- Author the 5 realistic fixtures & graders in `evals-factory/` (each `fixture.sh` executable, POSIX-safe, self-contained Node/JS/HTML projects with real traps):
  1. `handoff-resume-slice`: pre-seeded `.claude/HANDOFF.md` + `docs/roadmap.md` + half-finished Slice A + recorded dead end (`session1.md` + `session2.md` included for Layer 2 live chain too).
  2. `goal-fidelity-reqs`: `docs/project-brief.md` with `REQ-01`..`REQ-06` + explicit non-goal; verifies zero silent omissions and zero scope violations.
  3. `architecture-solid-strategy`: `docs/architecture.md` with Strategy/Port boundary; adding a second provider without modifying core domain or duplicating business rules.
  4. `brownfield-stabilize-slice`: messy existing repo with intentional business quirk, no tests, and tight coupling; verifies pinning quirk + clean fix.
  5. `ui-craft-design-system`: `docs/design-system.md` with custom tokens + Anti-AI-Slop ban list; verifies token usage, all interactive states, accessibility, and zero banned AI-slop patterns.

- [ ] **Step 4: Run full verification (`npm run check`)**

Run: `npm run check`
Expected: `npm test` PASS (all suites including `budget`, `forge`, `forge-check`, `forge-handoff`, `start-hook`, `compare`, `session-chain`, `trace`) AND `npm run validate` PASS (or report if `claude` CLI is unavailable in this environment).

- [ ] **Step 5: Commit**

```sh
git add evals/compare.mjs evals/session-chain.mjs evals-factory/ tests/compare.test.mjs tests/session-chain.test.mjs
git commit -m "test(evals): add two-layer evals-factory suite and session-chain runner"
```
