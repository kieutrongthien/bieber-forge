# Bieber Forge: Veteran Software Factory Design

> Archived on 2027-01-01. Done: released in 0.4.0. The boxes below were never ticked and are not open work.

Date: 2026-12-28
Status: Approved 2026-12-28 (implemented on feat/software-factory)

## 1. Intent & Why

Bieber Forge v0.3 proved that always-on session rules and deterministic check hooks improve single-task coding reliability while keeping token overhead low. However, v0.3 is still a **task-level coding guard**, not an end-to-end **Software Factory**.

Today, taking a product from zero (empty repository) or half-finished (brownfield repository) to a complete, production-ready release still breaks down in five structural ways:

1. **Missing engineering lifecycle stages.** `init` jumps directly from a business brief (`project-brief.md`) to coding a first version. There is no Architecture & Technical Design stage, no UI Design System & visual prototype gate, no Brownfield Stabilization stage, and no project-level Delivery Roadmap.
2. **Broken cross-session and cross-agent continuity.** `docs/work/<name>.md` tracks only one isolated large task and is deleted upon completion. `hooks/start.mjs` injects only `rules.md`, never active project state. When Slice A is left unfinished today and resumed tomorrow in a new Claude Code session—or handed off to Codex or Antigravity when Claude Code quota runs out—the incoming agent starts blind and must re-audit the codebase.
3. **No systematic traceability to the product goal.** Requirements in the brief are not indexed (`REQ-xx`) or traced through Milestones, Slices, Acceptance Checks, Tests, and PO Demos. Work can pass unit tests while drifting from what the Product Owner actually asked for.
4. **Shallow architecture and engineering craft guidance.** `work` and `reviewer` catch local bugs and patchwork, but do not systematically establish or enforce SOLID boundaries, pragmatic DRY, intentional Design Patterns, or Architectural Decision Records (ADRs).
5. **Minimal UI/UX craft and release rigor.** `skills/work/references/interface.md` is seven lines long and provides no defense against generic "AI slop" interfaces. `release` lacks a structured Production Readiness Gate before shipping.

**Core metaphor:** Bieber Forge should operate like a **veteran software engineering team that has shipped together for decades**, working for a **Product Owner (PO)**. The PO decides *what, why, priorities, business rules, and acceptance*; the Agent team owns *architecture, slicing, coding, debugging, QA, continuity, and release preparation*.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Maximum fidelity to the agreed product goal.** Every requirement is traceable from Brief (`REQ-xx`) -> Roadmap Milestone/Slice -> Acceptance Checks -> Automated Tests -> Independent Review -> PO Demo.
- **Full lifecycle coverage (greenfield and brownfield).** Take either an empty folder or a messy half-finished repository all the way through Discovery, Architecture & UI Design, Milestone/Slice Delivery, Verification, Production Release, and Incident/Learning loops.
- **Zero-reaudit continuity across sessions and AI tools.** Resuming an unfinished Slice tomorrow in a fresh Claude Code session, Codex, or Antigravity requires reading one compact living handoff file (automatically injected in Claude Code; read first via `AGENTS.md` in Codex/Antigravity).
- **Veteran engineering craftsmanship.** Deliberate system architecture, SOLID boundaries, pragmatic DRY, and fitting Design Patterns—anchored in project-specific conventions and verified by independent review.
- **Intentional, non-"AI slop" UI craft.** Dedicated design-system planning, distinctive domain-fit aesthetic direction, PO visual prototype approval before scaling screens, and real visual verification.
- **PO-native communication.** Decisions, trade-offs, progress, demos, and release gates are presented in Product Owner language (outcomes, risks, visual/behavioral proof), keeping coding and debugging mechanics inside the engineering team.

### Non-Goals
- **No external plugin dependencies.** Bieber Forge stays completely self-contained. Design craft principles are distilled natively into Bieber Forge rather than requiring external design plugins.
- **No heavy multi-persona agent swarm.** We will not introduce 6+ chatting role-play agents (PM, Architect, Frontend, Backend, DevOps, QA) that multiply token cost, break on Codex/Antigravity, and cause telephone-game drift.
- **No replacing the project's own CI or ecosystem tools.** Bieber Forge wires and verifies the project's own type-checker, linter, formatter, test runner, and browser verification tools.

### Anti-Goals (What Would Count as Failure)
- **Bloated always-on context that lowers model accuracy.** Heavy process instructions loaded on every turn hurt strong models (Sonnet/Opus) and slow small models. Static session overhead must stay lean.
- **Documentation theater.** Generating sprawling specs that nobody updates and that immediately rot. Every living artifact has a strict purpose, tight size cap, and automated drift checks in `audit.mjs`.
- **Claude-Code-only state lock-in.** Storing handoff or roadmap state exclusively in `.git/forge/` or Claude-only memory, leaving Codex and Antigravity blind when switching tools.
- **Premature over-engineering.** Applying SOLID or Design Patterns dogmatically to trivial scripts. Craft rules must match project scale and real domain boundaries.

---

## 3. Hard Constraints

### Decided by the User
- **User role:** Product Owner (owns vision, priorities, business rules, approvals, UAT). Engineering (architecture, slicing, coding, debugging, QA, handoff, release prep) belongs to the Agent.
- **Cross-tool runtime:** Primary environment is **Claude Code**, with regular fallback to **Codex** and **Antigravity** (e.g., when quota is exhausted). All living project state must be portable across all three tools.
- **Quality priorities:** (1) Highest possible accuracy to the agreed product goal, (2) SOLID, DRY, and effective Design Patterns, (3) Non-AI-looking UI informed by dedicated design skills.
- **Roadmap-authorized autonomous execution:** Once the PO approves the Brief, Architecture, Visual Prototype (if UI), and Roadmap in Stage 2 (`design`), `work` executes roadmap Slices **autonomously** through the Milestone without pausing for per-slice approval—stopping only for genuine ambiguities/`[OPEN]` product questions, Red Zone / irreversible action approvals, hard blockers, and the **Milestone PO Demo Gate**. (Ad-hoc Large tasks outside the roadmap keep the existing draft-and-approve gate.)
- **Local/gitignored handoff baton:** The live handoff file (`.claude/HANDOFF.md`) stays **local and untracked by git** in both `shared` and `personal` modes so switching between Claude Code, Codex, and Antigravity on the same machine is instant without polluting commit history, causing branch merge conflicts, invalidating check fingerprints, or tripping `release`'s clean-tree gate.
- **Spec location in this repo:** `docs/specs/` (never `docs/superpowers/`).

### Inherited Repository Rules (`AGENTS.md`)
- **Runtime:** Plain Node.js 22+, zero npm dependencies, working cleanly on Linux, macOS, and Windows.
- **Self-contained project hooks:** Everything in `templates/hooks/` runs in target projects without this plugin installed and imports nothing from `scripts/`.
- **Safe plugin hooks:** `hooks/` runs in every session of every project, exits `0` on any error, writes nothing into the target project, and stays silent/unchanged (`rules.md` only) in projects that have not opted into Bieber Forge factory artifacts.
- **Do not reword `hooks/rules.md` without eval measurement.** The benchmark measured its wording.
- **Auto-invocation boundary:** Only `work` starts automatically; all other skills (`init`, `design`, `handoff`, `release`, `learn`, `doctor`) keep `disable-model-invocation: true`.
- **Language:** Everything in this repository is in English; skills instruct the agent to converse in the user's language.
- **Modes:** Full support for both `shared` mode (committed to git for teams) and `personal` mode (hidden via `.git/info/exclude`).

### Engineering Calls Made in This Design (Architect Calls — Confirm While Reading)
1. **Keep existing static token budget limits intact (`tests/budget.test.mjs`) via `contract.md` routing.**
   - Static every-session budget remains `<= 600` tokens (no new auto-invoked skills; upgrade `reviewer` in place rather than adding more always-registered agents).
   - Dynamic handoff injection in `hooks/start.mjs` fires **only** when a project contains an active `.claude/HANDOFF.md`, is capped at `<= 1,000` bytes (~250 tokens), and can be disabled via `"handoff": false` in `.claude/forge.json` or `BIEBER_FORGE=off`.
   - Deep Architecture, UI Design System, and Roadmapping playbooks live inside `/bieber-forge:design` (`skills/design/references/`), costing **0 tokens** during regular `work` sessions.
   - Factory Roadmap / `REQ-xx` / `.claude/HANDOFF.md` / Milestone PO Demo mechanics live in `skills/work/references/contract.md` (which `tests/budget.test.mjs` excludes from the `medium <= 1,500` budget while keeping `large <= 6,000`). `skills/work/SKILL.md` adds only a one-line routing trigger to `contract.md` (trimming ~15–20 tokens of redundant wording) so ad-hoc Small/Medium tasks keep their eval-tested wording and stay under `1,500` tokens. `work/references/craft.md` and `work/references/interface.md` stay sharp execution checklists (`<= 380` tokens each).
2. **Keep artifact storage flat, predictable, and cross-tool safe across both modes.**
   - **Shared mode (committed):** `docs/project-brief.md`, `docs/architecture.md`, `docs/design-system.md` (if UI), `docs/roadmap.md`, `docs/work/<slice>.md` (while in flight). **Local/git-excluded:** `.claude/HANDOFF.md` (excluded via `.git/info/exclude` by `apply.mjs`, so it never dirties `git status` or invalidates `forge-check.mjs`). `AGENTS.md` is the universal boot map read by Claude Code, Codex, and Antigravity.
   - **Personal mode (all hidden via `.git/info/exclude`):** `.claude/project-brief.md`, `.claude/architecture.md`, `.claude/design-system.md`, `.claude/roadmap.md`, `.claude/work/<slice>.md`, `.claude/HANDOFF.md`, `CLAUDE.local.md`, plus an excluded `AGENTS.override.md` (when not tracked by the repo) so Codex also auto-boots in personal mode. Because Antigravity reads `AGENTS.md` rather than `CLAUDE.local.md` or `AGENTS.override.md`, personal mode documents that Antigravity users start a session by pointing it to `.claude/HANDOFF.md` (in `shared` mode, all three tools auto-boot via `AGENTS.md`).
3. **Clean greenfield boundary across `init` → `design` → `S1.1`.**
   - `init` (greenfield) captures PO-fixed tech constraints only, sets up `AGENTS.md`, hooks (`check: null`), and permissions, and verifies `audit.mjs` is clean. (On brownfield repos, `init` wires `--check` and proves `forge-check.mjs` fires immediately.)
   - `design` decides the stack/architecture/patterns (`docs/architecture.md`), roadmap (`docs/roadmap.md`), and—for UI projects—writes `docs/design-system.md` plus **one standalone interactive HTML/CSS visual prototype** (`docs/prototypes/key-screen.html`, zero stack/build lock-in) for PO visual approval before scaffolding.
   - Slice `S1.1` (first Slice of `M1` in `work`) scaffolds the real app, test/lint/typecheck harness, and CI, wires `--check` via `apply.mjs`, and proves `forge-check.mjs` fires (exit 2 on deliberate break, exit 0 on restore).
4. **Add exactly two new user-invoked skills (`design`, `handoff`).**
   - Total user-facing command surface: `init`, `design`, `work`, `handoff`, `release`, `learn`, `doctor` (7 commands covering the full SDLC cleanly).
5. **Non-blocking `PreCompact` mechanical snapshot (`templates/hooks/forge-handoff.mjs`).**
   - `PreCompact` never blocks compaction (avoiding trapping users at full context). Instead, `forge-handoff.mjs --precompact` writes a mechanical working-tree snapshot (branch, `git status --short`, `git diff --stat`, last commit, check state, staleness relative to `.claude/HANDOFF.md`) to `.git/forge/handoff-snapshot.json` (or temp dir outside git) and exits `0`. On `SessionStart(compact)`, `hooks/start.mjs` merges any staleness warning + dirty-file summary into the injected digest. Running `node .claude/hooks/forge-handoff.mjs --status` works identically from Claude Code, Codex, Antigravity, or a terminal.
6. **Two-layer `evals-factory/` evaluation harness.**
   - Layer 1 uses pre-seeded single-session fixtures in `evals/compare.mjs --set factory` (immediate compatibility with `claude plugin eval`). Layer 2 adds a lightweight two-session runner (`evals/session-chain.mjs`) for 2–3 end-to-end write-then-resume continuity cases.

---

## 4. The Cross-Agent Living Artifact System

Every artifact is plain Markdown with lightweight structured headers so humans (PO), Claude Code, Codex, Antigravity, and deterministic Node scripts (`audit.mjs`, `start.mjs`) can all read and validate it without parsing fragile prose.

| Artifact (Shared / Personal) | Owner Stage | Purpose & Hard Rule | Size Target |
| --- | --- | --- | --- |
| `docs/project-brief.md`<br>`.claude/project-brief.md` | `init` | Product goal, users, numbered requirements (`REQ-01`, `REQ-02`, ...), domain rules, non-goals, quality bar, risks, brownfield zones & known problems. | 1–2 pages |
| `docs/architecture.md`<br>`.claude/architecture.md` | `design` | System context, module/layer boundaries & dependency direction (SOLID), pragmatic DRY rules, chosen Design Patterns (when to use + 1 project exemplar path), data model & API contracts, numbered ADRs (`ADR-01`, ...). | 1–3 pages |
| `docs/design-system.md`<br>`.claude/design-system.md` | `design` *(UI projects only)* | Aesthetic direction tied to product domain, signature visual element, typography pairing & scale, semantic color palette (4–6 core tokens), spacing/layout rhythm, motion rules, explicit **Anti-AI-Slop Ban List**, component states, accessibility floor, and reference path to the PO-approved prototype screen. | 1–2 pages |
| `docs/roadmap.md`<br>`.claude/roadmap.md` | `design`, updated by `work` | Ordered Milestones (`M0` Stabilization for brownfield, `M1` MVP, `M2` ..., `Mn` Launch) broken into vertical Slices (`S1.1`, `S1.2`, ...). Each Slice lists: `Status` (`todo \| in_progress \| blocked \| review \| done`), `REQ` IDs covered, dependencies, PO Demo criteria, and link to active `docs/work/<slice>.md` when in flight. | 1–2 pages |
| `.claude/HANDOFF.md`<br>*(local & git-excluded in both modes)* | `work`, `handoff` | **The cross-session & cross-agent baton.** Strictly structured and overwritten in place so it never grows stale. Contains: Active Milestone & Slice, Status, Branch & Last Verified Commit, Last Check Result, Completed Steps, **Exact Next Step** (file/symbol/action), Active Decisions & Constraints, Open PO Questions / Blockers, and **Dead Ends Already Tried**. Excluded via `.git/info/exclude` so it never dirties git or breaks `release`. | **Hard cap: <= 80 lines** |
| `docs/work/<slice>.md`<br>`.claude/work/<slice>.md` | `work` | Detailed contract for a single large/risky Slice while in flight (Acceptance Checks mapped to `REQ-xx`, sub-slices, edge cases, proof log). Archived/deleted when Slice is `done`, after lasting decisions move to `architecture.md` or `project-brief.md` and `roadmap.md` marks the Slice `done`. | 1–2 pages |

### Universal Cross-Tool Boot Protocol (`AGENTS.md`)

Because Codex and Antigravity do not execute Claude Code hooks, the generated `AGENTS.md` template (and `CLAUDE.local.md` / excluded `AGENTS.override.md` in personal mode) begins with a crisp **Session Boot & Handoff Protocol** right after the project summary:

1. **On session start:** Check if `.claude/HANDOFF.md` exists. If it does, read it first, verify `git status` and the last commit, and resume from `Exact Next Step` instead of re-auditing the repository. (Because `.claude/HANDOFF.md` is local/ephemeral and may not exist on fresh clones, `audit.mjs` treats it as an optional runtime file and never raises a `dead-reference` error when absent.)
2. **Source of truth map:** A compact table linking `project-brief.md` (product truth), `architecture.md` (code structure & patterns), `design-system.md` (UI rules), and `roadmap.md` (delivery order).
3. **Before stopping or switching tools:** Update `.claude/HANDOFF.md` with current state, exact next step, check status, and any dead ends tried.

In **Claude Code**, this happens automatically on top of `AGENTS.md`:
- `hooks/start.mjs` (`SessionStart: startup|clear|compact`) checks whether `.claude/HANDOFF.md` exists and has a non-`idle` status. If found, it appends a deterministic compact summary (`<= 1,000` bytes) after `rules.md`—plus any `[STALE HANDOFF]` mechanical diff notice written by `PreCompact`. If no `.claude/HANDOFF.md` exists (or in non-Forge repos), `hooks/start.mjs` outputs **only** `rules.md`, identical to v0.3.
- A non-blocking `PreCompact` hook (`templates/hooks/forge-handoff.mjs --precompact`, wired by `apply.mjs`) deterministically captures working-tree state into `.git/forge/handoff-snapshot.json` (or system temp dir outside git) before context compaction so post-compact sessions immediately see any files modified since `.claude/HANDOFF.md` was last saved.

---

## 5. End-to-End 6-Stage Software Factory Lifecycle

```mermaid
flowchart LR
  S1["1. Init<br/>Brief + Audit"] --> G1{"PO approves<br/>Brief & REQ-xx"}
  G1 --> S2["2. Design<br/>Arch + UI Spec + Roadmap"]
  G1 -. "Skip for tiny tool" .-> S3
  S2 --> G2{"PO approves<br/>Plan + UI Prototype"}
  G2 --> S3["3. Work<br/>Slice Loop + Craft + Proof"]
  S3 <--> S4["4. Handoff<br/>Cross-Session / Codex / AGY"]
  S3 --> S5["5. Verify<br/>Independent Review + PO Demo"]
  S5 -- "Next Slice / Milestone" --> S3
  S5 -- "Release Candidate" --> S6["6. Release & Ops<br/>Readiness Gate + Ship + Learn"]
```

### Stage 1: Discover & Frame (`/bieber-forge:init` — Upgraded)
- **PO-native interview (Greenfield):** Speaks in product outcomes, user workflows, business rules, and quality bar—never dumps raw CLI flags or internal engineering jargon on the PO. Every concrete requirement is assigned a stable ID (`REQ-01`, `REQ-02`, ...) inside `docs/project-brief.md` so nothing is lost downstream.
- **Deep Brownfield Audit (Half-finished repos):** Before interviewing, the agent runs `scripts/scan.mjs` AND performs a structured baseline inspection:
  - What actually builds, runs, and passes today vs what is broken.
  - Current module layout, coupling hotspots, duplicated domain logic, and missing test harnesses.
  - Green / Yellow / Red zones (auto-seeded from `riskFolders`).
  - Produces a **Current State Diagnosis** in PO terms and explicitly schedules a **Milestone 0 (`M0`: Stabilization & Safety Net)** in the upcoming roadmap when tests are missing or builds are broken, rather than stacking new features onto an unstable base.
- **Clean greenfield handoff to `design`:** On greenfield repos, `init` captures only PO-fixed platform/tech constraints (leaving stack architecture and code conventions to `design`), writes `AGENTS.md`, installs hooks (`check: null`) and permissions, confirms `audit.mjs` is error-free, and routes the PO cleanly to `/bieber-forge:design` (retaining a fast-track option only for tiny single-purpose scripts). On brownfield repos, `init` also wires `--check`, proposes CI if missing, and proves `forge-check.mjs` fires immediately.

### Stage 2: Architect, Design System & Roadmap (`/bieber-forge:design` — NEW Skill)
`disable-model-invocation: true`. Loads deep on-demand references from `skills/design/references/`:
- `references/architecture.md`: How to design clean, maintainable architecture grounded in SOLID, pragmatic DRY, and Design Patterns.
- `references/ui-craft.md`: Full Anti-"AI Slop" UI/UX design craft playbook.
- `references/roadmap.md`: How to slice a brief into verifiable Milestones and vertical Slices with `REQ-xx` traceability.

**Process inside `design`:**
1. **Prerequisite gate:** Reads `project-brief.md`. Refuses to design over `[OPEN]` questions; resolves gaps with the PO first.
2. **System Architecture (`docs/architecture.md`):**
   - Defines explicit module/layer boundaries and dependency rules (e.g., domain logic has zero framework/UI/DB imports — Dependency Inversion).
   - Establishes the project's **SOLID & DRY Contract**:
     - **S (Single Responsibility):** One cohesive reason to change per module/service; separate orchestration, business rules, and I/O adapters.
     - **O/L/I (Open/Closed, Liskov, Interface Segregation):** Narrow, behavior-honoring contracts at volatility points (payment providers, storage backends, parsers, notification channels).
     - **D (Dependency Inversion):** Domain depends on abstractions/ports; infrastructure implements them, making core business logic fast and deterministic to test.
     - **Pragmatic DRY (Rule of Three + Single Source of Truth):** Business rules, pricing/rounding, validation schemas, and domain constants have **one authoritative home** (never duplicated). Mechanical boilerplate is abstracted only after 3 real occurrences or a clear shared domain concept—never via speculative base-class hierarchies.
     - **Intentional Design Patterns:** Select patterns ONLY where a concrete requirement in the brief calls for them (e.g., Strategy for interchangeable pricing/auth/export rules, State Machine for order/booking lifecycles, Repository/Adapter for external services & persistence, Command/Idempotency key for financial actions, Factory/Builder for complex validated domain objects). Each chosen pattern is recorded with *why*, *where*, and *one exemplar file path* once created.
   - Records key technical choices and trade-offs as concise **ADRs** (`ADR-01`, ...).
   - For brownfield repos: documents **current vs target architecture** and incremental strangler/refactor boundaries so existing behavior stays green.
3. **UI Design System & Visual Prototype (`docs/design-system.md`, skipped for headless/CLI/API projects):**
   - Distilled natively from modern anti-AI-slop design craft (no external plugin required):
     - **Intentional Aesthetic Direction:** Pick a distinct, domain-authentic visual identity anchored to the PO's quality bar (e.g., editorial, utilitarian industrial, warm craft, dense analytical workstation, refined minimal)—never "generic modern SaaS".
     - **Signature Anchor:** Define one memorable visual/layout signature specific to the product.
     - **Typography Discipline:** Characterful, purposeful font pairing and clear typographic hierarchy/scale; explicitly ban defaulting blindly to unstyled system fonts or cookie-cutter Inter-everywhere unless the domain/brand explicitly calls for it.
     - **Color & Surface Discipline:** Constrained semantic token palette (primary surface, elevated surface, ink hierarchy, 1 dominant brand accent, semantic status colors) defined in one central token file; explicitly ban purple-indigo neon gradients, random rainbow badges, and low-contrast grey-on-grey cards.
     - **Spatial Rhythm & Layout Craft:** Break the monotonous 3-column uniform rounded-card grid; use deliberate layout hierarchy, asymmetric balance, real information density suited to the user's task, and crisp borders/hairlines/elevation.
     - **Purposeful Motion & Complete States:** Motion only where it clarifies state transitions or primary actions (respecting `prefers-reduced-motion`). Design every state upfront: loading skeleton, helpful empty state, actionable error state, no-permission state, overflow/long text, mobile + desktop viewports.
     - **Accessibility Floor:** Semantic landmarks, keyboard navigation with visible focus rings, WCAG AA contrast, labeled controls, status never conveyed by color alone.
   - **PO Visual Prototype Gate:** Before app scaffolding begins, build **one standalone interactive HTML/CSS visual prototype** (`docs/prototypes/key-screen.html`, zero stack/build lock-in) using real domain content (zero Lorem Ipsum), open it in a browser/screenshot it, and get explicit PO visual sign-off! (Archived or removed once the real UI screen lands in `M1`.)
4. **Delivery Roadmap (`docs/roadmap.md`):**
   - Breaks the project into Milestones (starting with `M0: Stabilization` for brownfield repos if needed; for greenfield repos, `S1.1` of `M1: Core MVP` scaffolds the real stack, test/lint/typecheck harness, and CI, wires `--check` via `apply.mjs`, and proves `forge-check.mjs` fires; then subsequent slices through `Mn: Launch Hardening`).
   - Breaks each Milestone into ordered vertical **Slices** (`S1.1`, `S1.2`, ...), each sized to complete cleanly in 1–2 sessions, listing exact `REQ-xx` coverage, dependencies, risk level, and **PO Demo Criteria** (what the PO will see/do to verify the slice).
   - Performs a **Requirement Coverage Check**: verifies every `REQ-xx` in `project-brief.md` appears in at least one Milestone/Slice (or is explicitly marked deferred/out-of-scope).
5. **Initializes `.claude/HANDOFF.md`** pointing to the first Slice (`S1.1` or `M0.1`).
6. **PO Approval Gate:** Presents a plain-language PO summary (architecture trade-offs in business terms, visual prototype if UI, milestone order & `REQ` coverage) and waits for approval before Stage 3 begins.

### Stage 3: Build & Slice Execution (`/bieber-forge:work` — Upgraded)
`work` remains the single auto-invoked skill and keeps its Small / Medium / Large risk-based sizing so trivial fixes stay fast with zero ceremony.

**Key upgrades to `work` (routed cleanly via `references/contract.md` to protect `medium <= 1,500` budget):**
1. **Roadmap-aware autonomous intake:** When working from an approved `roadmap.md` or active `.claude/HANDOFF.md`, `work` routes through `references/contract.md`: resumes the in-progress Slice from `.claude/HANDOFF.md` or picks the next `todo` Slice from `roadmap.md`. Because the PO already approved Brief + Design + Roadmap in Stage 2, `work` derives `docs/work/<slice>.md` directly from the approved `REQ-xx` and PO Demo criteria and executes **autonomously** slice-by-slice through the Milestone—pausing only for genuine `[OPEN]` product ambiguities, Red Zone / irreversible approvals, hard blockers, or the Milestone PO Demo Gate. (Ad-hoc Large tasks outside the roadmap retain the draft-and-approve gate.)
2. **Goal Traceability in Checks:** Acceptance checks for a Slice explicitly cite their `REQ-xx` IDs and include happy paths + failure/boundary/adversarial cases. Checks cannot be silently softened after approval.
3. **New Reference: `skills/work/references/craft.md` (<= 350 tokens):**
   - Loaded on Medium/Large feature, refactor, or architecture-touching work.
   - Checklist enforced against `docs/architecture.md`:
     - Respect layer boundaries & dependency direction (no business logic leaked into UI controllers/views or raw SQL inside domain services).
     - Single responsibility per module/function; extract cohesive domain units rather than bolting conditionals onto god-functions.
     - Pragmatic DRY: reuse the authoritative domain helper/validator/schema; apply the Rule of Three before inventing generic abstractions.
     - Use the project's documented Design Patterns at extension points; record any new pattern or boundary change as an ADR in `docs/architecture.md`.
     - Zero half-migrated state or dead code left behind.
4. **Upgraded Reference: `skills/work/references/interface.md` (<= 380 tokens):**
   - Rebuilt from 7 lines into a tight execution checklist anchored to `docs/design-system.md`:
     - Consume tokens/components from `docs/design-system.md`; never hardcode ad-hoc hex colors, font sizes, or spacing.
     - Enforce the Anti-AI-Slop check (no generic SaaS card grids, unrequested purple gradients, placeholder metrics, or decorative clutter).
     - Implement all 7 states (loading, empty, error with recovery, no permission, single item, high density, long text) + full keyboard & contrast accessibility.
     - Mandatory visual proof: open in browser/simulator at desktop & mobile widths, inspect rendered screenshots and console logs, fix visual defects before claiming done. If no visual tool is available, state explicitly that visual proof is pending.
5. **Continuous Handoff Maintenance:**
   - When starting a Slice: update `roadmap.md` (`in_progress`) and `.claude/HANDOFF.md`.
   - After each completed sub-slice or green commit: update `.claude/HANDOFF.md` (`Completed Steps`, `Exact Next Step`, `Last Verified Commit`).
   - On blocker or failed debug attempt (after 2 failed hypotheses): record the dead ends in `.claude/HANDOFF.md` so neither this session nor tomorrow's Codex/Antigravity session repeats them.
   - On Slice completion: move lasting architectural/product decisions to `architecture.md` / `project-brief.md`, tick the Slice `done` in `roadmap.md`, delete `docs/work/<slice>.md`, and update `.claude/HANDOFF.md` to point to the next Slice (or `milestone_demo` / `idle`).

### Stage 4: Seamless Continuity & Cross-Agent Handoff (`/bieber-forge:handoff` — NEW Skill + Hook Support)
`disable-model-invocation: true`. Solves the exact Slice A -> tomorrow / Codex / Antigravity handoff problem.

**Three coordinated mechanisms:**
1. **`/bieber-forge:handoff` skill** (also usable via `/bieber-forge:handoff status` to inspect factory state):
   - Runs the project's check command (or reads last verified state without mutating code).
   - Inspects `git status`, `git diff --stat`, recent commits, `docs/roadmap.md`, and active `docs/work/*.md`.
   - Writes a fresh, crisp `.claude/HANDOFF.md` (`<= 80` lines, local & git-excluded in both modes) using the standard template (`templates/files/HANDOFF.md`):
     - `Updated`: ISO timestamp + tool/model label (e.g., `Claude Code`)
     - `State`: `active | blocked | milestone_demo | idle`
     - `Milestone & Slice`: ID, title, `REQ-xx` list
     - `Git`: branch, last verified commit, dirty files summary
     - `Check Status`: pass / fail (with exact failing test/error summary) / not run
     - `Done in this Slice`: concrete completed items
     - `Exact Next Step`: file path, symbol/component, and the immediate next action
     - `Decisions & Constraints`: active choices not yet merged into `architecture.md`
     - `Dead Ends Tried`: hypotheses/approaches that failed and why (prevents infinite loops across agents!)
     - `Open PO Questions / Blockers`: anything waiting on the PO
   - Prints a 5-line PO status summary + confirms the repo is ready to resume in Claude Code, Codex, or Antigravity.
2. **Automatic Claude Code `SessionStart` Handoff Injection (`hooks/start.mjs`):**
   - After reading `rules.md`, checks for `.claude/HANDOFF.md`.
   - If the file exists and `State:` is not `idle`, extracts a deterministic compact digest (capped at `<= 1,000` bytes / ~250 tokens), appends any `[STALE HANDOFF]` mechanical diff summary from `.git/forge/handoff-snapshot.json` when code changed since `.claude/HANDOFF.md` was updated, and attaches a one-line instruction: *"Active Bieber Forge handoff found. Resume from Exact Next Step after verifying git status."*
   - Zero writes to repo, exit code `0` on any error, completely silent when no `.claude/HANDOFF.md` exists.
3. **Non-Blocking Context-Loss Guard (`PreCompact` hook in `templates/hooks/forge-handoff.mjs`):**
   - Wired by `apply.mjs` into project settings alongside `forge-check.mjs` and `forge-format.mjs`.
   - Deterministic Node script (zero deps) runs on `PreCompact` without blocking compaction: records branch, `git status --short`, `git diff --stat`, last commit, check state from `stateStore`, and staleness relative to `.claude/HANDOFF.md` into `.git/forge/handoff-snapshot.json` (or temp dir outside git) and exits `0`.
   - Also supports `node .claude/hooks/forge-handoff.mjs --status` to print a clean machine-readable JSON/Markdown snapshot from Claude Code, Codex, Antigravity, or a terminal.

### Stage 5: Independent Verification, Craft Audit & Milestone PO Demo (`agents/reviewer.md` — Upgraded)
- **Slice-Level Independent Review (`bieber-forge:reviewer`):**
  - Still runs **once** per large/risky slice (evidence shows extra rounds inflate false alarms by 62%), completely independent and blind to the builder's self-assessment.
  - Now reads `AGENTS.md`, `project-brief.md`, `architecture.md` (if present), `design-system.md` (if UI changed), `roadmap.md`, and the active work file.
  - Audits in strict priority order across **5 dimensions**:
    1. **Goal Fidelity & Traceability:** Every promised `REQ-xx` and acceptance check is genuinely satisfied in behavior; no silently altered check text, no missing edge cases, no unrequested scope creep.
    2. **Correctness & Safety:** Money, object-level authorization, idempotency/concurrency, untrusted input (SQL/shell/HTML/path), secret leakage, external-service failure handling.
    3. **Architecture & Craft (SOLID / DRY / Patterns):** Layer boundary violations, god-functions/mixed responsibilities, duplicated business rules, misused or missing documented patterns, patchwork workarounds, half-migrated state.
    4. **UI & Visual Craft** *(when UI files changed)*: Compliance with `design-system.md` tokens/components, anti-AI-slop violations, missing UI states (loading/empty/error/mobile), accessibility defects, and whether real visual proof was captured.
    5. **Proof Integrity:** Changed behavior covered by meaningful tests that fail without the fix; zero weakened tests, skipped assertions, or loosened types.
- **Milestone PO Acceptance & Demo Gate (part of `work` when the last Slice of a Milestone finishes):**
  - Generates a concise, jargon-free **PO Milestone Demo Report**:
    - **Requirement Coverage Table:** `REQ-xx` | Slice | How Verified (automated test / live run / screenshot) | Status.
    - **How to Try It:** Exact steps / URL / user flows for the PO to inspect.
    - **Known Limits & Trade-offs:** Honest gaps or deferred items.
    - Waits for PO sign-off before advancing `roadmap.md` to the next Milestone.

### Stage 6: Production Readiness, Release & Institutional Memory (`/bieber-forge:release`, `learn`, `doctor`, `audit.mjs` — Upgraded)
- **Upgraded `/bieber-forge:release`:**
  - Adds a **Production Readiness Gate** before shipping a milestone/major release:
    1. **Goal & Roadmap Gate:** All target Milestone Slices marked `done` in `roadmap.md`; zero unresolved critical/high findings; `HANDOFF.md` clean (no half-finished slice).
    2. **Quality & Security Gate:** Full CI/check suite green on exact release commit; `audit.mjs` has 0 errors (no tracked/readable secrets, no placeholders, no open brief questions); security/risk checklist verified for changed risk areas.
    3. **Environment & Data Gate:** Required env vars/config keys exist in target environment; database migrations dry-run on realistic data and backward-compatible with currently running version (expand-migrate-contract).
    4. **Observability & Rollback Gate:** Error logging/health checks verified; explicit rollback command written down and tested/confirmed *before* deploying.
    5. **PO Go/No-Go Sign-Off:** Plain-language release summary (what users get, risks, rollback plan, post-deploy verification steps). Waits for explicit PO yes.
  - Preserves and tightens the 5-step Incident Response ("It is broken") flow.
- **Upgraded `/bieber-forge:learn`:**
  - Explicitly includes **architecture/SOLID violations**, **goal-drift mistakes**, and **UI design-system violations** in its guard hierarchy (preferring lint/boundary/type rules and automated tests over prose lines).
- **Upgraded `/bieber-forge:doctor` & `scripts/audit.mjs`:**
  - Adds deterministic **Factory Hygiene Checks** (zero LLM cost):
    - `handoff-stale` (warn): `.claude/HANDOFF.md` exists with `State: active` while the repo has newer commits/changes or points to a Slice already marked `done` in `roadmap.md`.
    - `handoff-too-long` (warn): `.claude/HANDOFF.md` exceeds 100 lines (loses its fast-boot value).
    - `roadmap-req-orphan` (warn): `REQ-xx` IDs exist in `project-brief.md` that are neither mapped in `roadmap.md` nor explicitly listed under deferred/out-of-scope.
    - `factory-doc-unlinked` (warn): `architecture.md`, `design-system.md`, or `roadmap.md` exists on disk but is not linked in the active instruction file (`AGENTS.md` in shared mode, `CLAUDE.local.md` in personal mode). Note: `.claude/HANDOFF.md` is treated as an optional ephemeral file and never triggers `dead-reference` when absent.
    - `work-file-stale` (warn): An active file in `docs/work/` (or `.claude/work/`) belongs to a Slice already marked `done` or untouched alongside a `.claude/HANDOFF.md` pointing elsewhere.

---

## 6. Measuring Success: Evolving the Eval Suite

Current evals (`evals/` and `evals-holdout/`) consist of small, single-session tasks where Sonnet without a plugin already scores 100% and Haiku ~90%. They cannot measure a Software Factory.

We will evolve the evaluation strategy in two layers:
1. **Regression Guard on Existing Suite:** Existing unit tests (`npm run check`), token budget tests (`tests/budget.test.mjs`), and existing single-task holdout evals must **not regress** (confirming zero harm to small tasks and strong models).
2. **New Factory Benchmark Suite (`evals-factory/`), built in two layers:**
   - **Layer 1 — Single-session pre-seeded fixtures (`evals/compare.mjs --set factory`):** Works directly with `claude plugin eval` to measure:
     - **Handoff Resumption Cases:** Pre-seeded `.claude/HANDOFF.md` with half-finished Slice A and recorded dead ends; measures whether Session 2 resumes cleanly without repeating dead ends or breaking Slice A invariants.
     - **Goal-Fidelity & Multi-Requirement Cases:** Realistic brief with 6–8 interacting `REQ-xx` rules + explicit non-goals; graded on zero silent omissions or scope violations.
     - **Architecture & Craft Cases:** Multi-module feature/extension tasks graded on SOLID boundary adherence, absence of duplicated business logic, and clean extensibility (e.g., adding a second provider/strategy without modifying core domain logic).
     - **Brownfield Stabilization Cases:** Half-finished repo with subtle quirks, broken test harness, and tight coupling; graded on preserving intentional quirks while safely shipping the new slice.
     - **UI Craft Cases:** Front-end tasks graded with concrete rubrics against `design-system.md` tokens, state completeness, accessibility, and anti-AI-slop criteria.
   - **Layer 2 — Live two-session continuity runner (`evals/session-chain.mjs`):** Orchestrates 2–3 end-to-end cases where Session 1 builds part of Slice A and writes its handoff, and Session 2 starts fresh on the resulting workspace—measuring the complete write-then-resume loop against plain Claude Code and competing plugins.

---

## 7. Phased Delivery Strategy (High-Level)

To keep changes safe, verifiable, and shippable incrementally without breaking v0.3 users:

- **Phase 1 — Cross-Session & Cross-Agent Continuity Foundation:**
  - `templates/files/HANDOFF.md`, updated `templates/files/AGENTS.md` (universal boot protocol for Claude Code / Codex / Antigravity).
  - `/bieber-forge:handoff` skill.
  - `hooks/start.mjs` dynamic handoff injection (only when active `HANDOFF.md` exists, capped `<= 1,000` bytes).
  - `templates/hooks/forge-handoff.mjs` (`PreCompact` + CLI `--status`), wired via `scripts/apply.mjs`.
  - Unit tests covering all hooks, shared/personal modes, Windows/macOS/Linux paths, and non-Forge zero-overhead invariance.
- **Phase 2 — Architecture, UI Design System & Roadmap (`/bieber-forge:design` + `init` Upgrade):**
  - `templates/files/architecture.md`, `design-system.md`, `roadmap.md`, and upgraded `project-brief.md` (`REQ-xx` IDs).
  - New skill `skills/design/SKILL.md` + references (`architecture.md`, `ui-craft.md`, `roadmap.md`).
  - Upgraded `skills/init/` (PO-native framing, brownfield deep audit + M0 stabilization path, handoff to `design`).
- **Phase 3 — Veteran Execution, Craft & Independent Verification (`work` + `reviewer` Upgrade):**
  - New `skills/work/references/craft.md` (SOLID, pragmatic DRY, Design Patterns).
  - Rebuilt `skills/work/references/interface.md` (anti-AI-slop execution checklist + visual verification).
  - Upgraded `skills/work/SKILL.md` & `references/contract.md` (roadmap intake, `REQ-xx` traceability, live `HANDOFF.md` updates, Milestone PO Demo Gate).
  - Upgraded `agents/reviewer.md` (5-dimension audit: Goal Fidelity, Safety, SOLID/Craft, UI Craft, Proof Integrity).
  - Enforce `tests/budget.test.mjs` throughout.
- **Phase 4 — Production Readiness, Factory Hygiene & Factory Evals (`release`, `learn`, `doctor`, `audit.mjs`, `evals-factory/`):**
  - Upgraded `skills/release/SKILL.md` (Production Readiness Gate + PO Go/No-Go).
  - Upgraded `skills/learn/SKILL.md` & `skills/doctor/SKILL.md`.
  - New deterministic factory checks in `scripts/audit.mjs` + tests in `tests/forge.test.mjs`.
  - Updated `docs/how-it-works.md`, `docs/design.md`, `docs/customizing.md`, `docs/improvement-plan.md`, `README.md`, `CHANGELOG.md`.
  - New `evals-factory/` benchmark cases and measurement plan (requiring user approval before running paid evals).

---

## 8. Left to the Implementation Planner / Builder

The following technical details are intentionally left to the implementation plan (`writing-plans`) and builder:
- Exact JSON/regex parsing details for extracting the compact `HANDOFF.md` digest in `hooks/start.mjs` and validating `REQ-xx` / Slice links in `scripts/audit.mjs`.
- Exact CLI flags for `scripts/apply.mjs` to opt in/out of `forge-handoff.mjs` (`PreCompact`) while maintaining full backward compatibility with existing `.claude/forge.json` files.
- Exact wording compression of `skills/work/SKILL.md`, `craft.md`, and `interface.md` to satisfy `tests/budget.test.mjs` (`session <= 600`, `medium <= 1,500`, `large <= 6,000`).
- Exact file fixtures and automated graders for each case in `evals-factory/`.
- Version bump scheme (`0.4.0` vs incremental `0.4.0`–`0.7.0` per phase).
