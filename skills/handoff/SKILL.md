---
name: handoff
description: Save or inspect the cross-session and cross-agent handoff baton (.claude/HANDOFF.md) so a new session, Codex, or Antigravity can resume immediately.
disable-model-invocation: true
argument-hint: "[status | note for the next session]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.mjs" *)
---

# Handoff or inspect factory status

Input: $ARGUMENTS

Talk to the user in the language they write in. Write `.claude/HANDOFF.md` in English unless the project uses another language.

## If input is `status`

1. If `.claude/hooks/forge-handoff.mjs` exists, run `node .claude/hooks/forge-handoff.mjs --status`.
2. Otherwise read `.claude/HANDOFF.md`, `docs/roadmap.md` (or `.claude/roadmap.md`), and run `git status --short` and `git log -1 --oneline`.
3. Give the Product Owner a short status summary: current Milestone and Slice, check state, what is done, what is next, and any blocker waiting on them. Stop here.

## Otherwise: save a clean handoff baton

1. Inspect live repository state: `git branch --show-current`, `git log -1 --oneline`, `git status --short`, and `git diff --stat`. Do not modify application code.
2. Read the active roadmap (`docs/roadmap.md` or `.claude/roadmap.md`) and any open work contract (`docs/work/` or `.claude/work/`).
3. Record the real check status from this session (pass, fail with the exact failing test/command, or not run). Never invent a passing check.
4. Write the new handoff to `HANDOFF.draft.md` in the project folder, following `${CLAUDE_PLUGIN_ROOT}/templates/files/HANDOFF.md`, then run `node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.mjs" --from HANDOFF.draft.md`. It replaces `.claude/HANDOFF.md` and removes the draft:
   - Keep it **at most 80 lines**. Overwrite stale items instead of appending a diary.
   - Set `State:` to `active` (mid-slice), `blocked` (waiting on PO or external issue), `milestone_demo` (Milestone ready for PO Demo), or `idle` (no open slice).
   - Fill `Exact Next Step` with the exact file path, symbol/component, and immediate next action so an incoming agent does not re-audit the repo.
   - Fill `Dead Ends Tried` with any hypothesis or approach that failed and why, so the next session or tool does not repeat it.
   - Never put secrets or env values in `.claude/HANDOFF.md`.
5. Confirm `.claude/HANDOFF.md` does not show up in `git status` (it is local and git-excluded in both shared and personal modes). If it appears untracked on a fresh clone or shared repo, add `.claude/HANDOFF.md` to `.gitignore` (or run `apply.mjs` locally).
6. Reply to the Product Owner in at most 5 lines: current Milestone/Slice, check status, exact next step, blockers (if any), and confirm the repo is ready to resume in Claude Code, Codex, or Antigravity.
