# Delivery roadmapping & vertical slicing

Goal: turn `project-brief.md` into an ordered delivery plan where every Slice delivers observable user value, maps to numbered `REQ-xx` requirements, and completes cleanly in 1–2 sessions.

Start from `<plugin>/templates/files/roadmap.md`.

## 1. Milestone structure

- **M0 — Stabilization & Safety Net (Brownfield only):** Include `M0` whenever an existing repo has failing builds/tests, no automated check command, or critical untested risk zones. Pin existing behavior and get a green check hook *before* adding new features.
- **M1 — Core MVP:** The smallest end-to-end product that satisfies the core `must` requirements and delivers a real user journey.
  - **Greenfield `S1.1` contract:** In a new project, Slice `S1.1` always includes scaffolding the chosen stack from `architecture.md`, setting up the test/lint/typecheck harness and minimal CI workflow, setting `"check": { "command": "..." }` in `.claude/forge.json` (or `forge.local.json`), proving `forge-check.mjs` fires (deliberate break -> exit 2 -> restore -> exit 0), and shipping the first thin vertical path. It is built in a session with `/bieber-forge:work` and committed; `factory-loop.mjs` refuses to start without a check and takes over from `S1.2`.
- **M2..Mn-1 — Feature Milestones:** Group remaining `REQ-xx` items by coherent user workflow or domain capability so each Milestone ends in a meaningful **PO Demo**.
- **Final Milestone — Launch Hardening:** Security/risk sweep, performance & accessibility verification, observability/error logging, migration dry-run, rollback verification, and `/bieber-forge:release` readiness.

## 2. Rules for vertical slices

- **Vertical, not horizontal:** Never create "Slice 1: build all DB tables, Slice 2: build all APIs, Slice 3: build all UI." Every Slice cuts through domain, persistence/API, and UI/CLI so it can be run, tested, and demonstrated on its own.
- **Right-sized:** Each Slice should fit comfortably in 1–2 focused sessions (roughly 2–5 acceptance checks). Split anything larger.
- **Explicit risk & dependencies:** Mark each Slice's risk (`small`, `medium`, `large`) using the brief's risk areas (`money`, `login`, `permissions`, `personal data`, `data model`, `public API`). Order dependencies top-down so Slice `S1.2` never waits on `S1.4`.
- **Optional columns for parallel runs:** `Depends` holds slice IDs separated by commas, or `-`. `Paths` holds folders or globs separated by commas, such as `src/api/**`. Slices run at the same time only when their `Paths` do not overlap. An empty cell, or a pattern without a slash, makes a slice run alone.
- **Concrete PO Demo Criteria:** Describe what the Product Owner will *do and see* when the Slice works—in product language, never "unit tests pass".

## 3. 100% Requirement Coverage Check

Before presenting `roadmap.md` to the PO:
1. List every `REQ-xx` ID from `project-brief.md` in the **Requirement coverage matrix**.
2. Confirm every `REQ-xx` maps to at least one Slice, OR is explicitly marked `deferred` with the PO's agreement.
3. Verify no Slice invents features listed under `Left out on purpose` in `project-brief.md`.
