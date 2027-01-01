---
name: design
description: Turn a confirmed project brief into a clean system architecture (SOLID, DRY, patterns), an anti-AI-slop UI design system with a PO-approved visual prototype, and a milestone/slice roadmap traced to REQ-xx IDs.
disable-model-invocation: true
argument-hint: "[optional focus, e.g. milestone or redesign area]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/forge-map.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.mjs" *)
---

# Architect, design system, and roadmap

Input: $ARGUMENTS

Plugin folder, written `<plugin>` in the reference files: `${CLAUDE_PLUGIN_ROOT}`

Talk to the user (the Product Owner) in the language they write in, using clear product language—explain engineering trade-offs by what they mean for accuracy, speed, cost, and future changes. Write repository files in English unless the project uses another language.

The plugin lies in `${CLAUDE_PLUGIN_ROOT}`. If that shows a variable and not a path, this is not Claude Code: the plugin is the folder two levels above this file. Write its path instead, and take the input from the message of the user.

## 1. Prerequisite gate

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" .` to determine `mode` (`shared` or `personal`) and locate the brief (`docs/project-brief.md` in shared mode, `.claude/project-brief.md` in personal mode).
2. Read the brief completely. If no brief exists, stop and ask the PO to run `/bieber-forge:init full`. The short path for existing projects does not write one.
3. If `briefConfirmed` is false or any `[OPEN]` remains, stop and resolve those open questions with the PO before designing. Never design over guessed business rules.
4. Check that core requirements have stable IDs (`REQ-01`, `REQ-02`, ...). If an older brief lacks IDs, assign them cleanly and confirm with the PO.

Destination paths:
- Shared mode: `docs/architecture.md`, `docs/design-system.md` (UI only), `docs/roadmap.md`, `docs/prototypes/key-screen.html` (UI prototype), `AGENTS.md`.
- Personal mode: `.claude/architecture.md`, `.claude/design-system.md`, `.claude/roadmap.md`, `.claude/prototypes/key-screen.html`, `CLAUDE.local.md` (and `AGENTS.override.md` if present).

## 2. System architecture

Read [references/architecture.md](references/architecture.md) and write `architecture.md` from `${CLAUDE_PLUGIN_ROOT}/templates/files/architecture.md`.

- Search current official documentation before choosing frameworks or libraries; cite primary links in ADRs.
- Define strict layer boundaries and dependency direction (SOLID), authoritative domain truth (pragmatic DRY), and only the Design Patterns justified by concrete `REQ-xx` items.
- When layer rules or module size limits are clear, write them to a JSON file and run `node "${CLAUDE_PLUGIN_ROOT}/scripts/apply.mjs" --dir . --arch <file>`, so `.claude/hooks/forge-arch.mjs` enforces them.
- For existing (brownfield) projects, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/forge-map.mjs" --dir . --max-tokens 2000` (if available) and read the real codebase first to map exported symbols, import coupling, and current hotspots vs target incremental boundaries.

## 3. UI design system & PO visual prototype (skip if headless/API/CLI)

If the project has a user interface:

1. Read [references/ui-craft.md](references/ui-craft.md) and write `design-system.md` from `${CLAUDE_PLUGIN_ROOT}/templates/files/design-system.md`.
2. Build **one standalone interactive HTML/CSS visual prototype** (`docs/prototypes/key-screen.html`, or `.claude/prototypes/key-screen.html` in personal mode) of the most representative screen using real domain content (zero Lorem Ipsum, zero build-system lock-in).
3. Open it in a browser or inspect a rendered screenshot at desktop and mobile widths if browser tools are available; fix visual flaws first.
4. Present the aesthetic direction and prototype to the PO for visual approval. Iterate until the PO approves the look before proceeding to coding. (Mark `Status: approved <date>` in `design-system.md` once accepted, then switch on `.claude/hooks/forge-ui.mjs`: write `ui.json` with `tokenFiles` and `"pages": "<command>"`, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/apply.mjs" --dir . --ui ui.json`, and delete `ui.json`. The command starts the app with sample data on a free port, prints one address per line, each optionally followed by a space and the cookie of a signed-in user, and keeps running. The gate opens these pages and the pages they link to on a phone and on a computer screen. `S1.1` creates the script, so name it in that slice.)

## 4. Delivery roadmap

Read [references/roadmap.md](references/roadmap.md) and write `roadmap.md` from `${CLAUDE_PLUGIN_ROOT}/templates/files/roadmap.md`.

- Break work into Milestones (`M0` Stabilization for brownfield when tests/build are unhealthy; `M1` Core MVP where greenfield `S1.1` scaffolds the stack, CI, and proves `forge-check.mjs`; subsequent Milestones through Launch Hardening). When slices can execute concurrently via `factory-loop.mjs --parallel`, add optional `Depends` and disjoint `Paths` columns.
- Verify 100% `REQ-xx` coverage: every requirement in `project-brief.md` must map to at least one Slice or be explicitly listed as deferred/out-of-scope.

## 5. Wire links & verify

1. Link the new living docs (`architecture.md`, `design-system.md` if created, `roadmap.md`) inside the `Read when needed` table of `AGENTS.md` (shared) or `CLAUDE.local.md` and `AGENTS.override.md` (personal, if present) so Claude Code, Codex, and Antigravity all discover them automatically. In shared mode, if the team also uses Gemini CLI or Antigravity, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/apply.mjs" --dir . --gemini` so `GEMINI.md` imports `@AGENTS.md`.
2. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" .` and fix any error or `factory-doc-unlinked` / `roadmap-req-orphan` warning.

## 6. PO approval gate

Show the Product Owner a concise plain-language summary (at most 18 lines):
- Key architectural choices and trade-offs in business terms
- Visual direction & prototype status (if UI)
- Milestone order, first Slice, and confirmation that all `REQ-xx` items are covered

Ask one question: **Is this design and roadmap approved to begin autonomous slice execution?**

Only **after** a clear yes:
1. Set `Status: approved <date>` on `architecture.md`, `design-system.md` (if present), and `roadmap.md`.
2. Initialize `.claude/HANDOFF.md`: fill `${CLAUDE_PLUGIN_ROOT}/templates/files/HANDOFF.md` into `HANDOFF.draft.md` with `State: active` pointing to the first Slice (`M0.1` or `S1.1`), then run `node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.mjs" --from HANDOFF.draft.md`.
3. For high-accuracy or risky milestones, offer `/bieber-forge:holdout` so the PO can author hidden holdout scenarios before autonomous slice execution (or `scripts/factory-loop.mjs`) begins. In a new project, build and commit `S1.1` with `/bieber-forge:work` before starting `factory-loop.mjs`.

Do not initialize an active handoff or start writing production application code before PO approval.
