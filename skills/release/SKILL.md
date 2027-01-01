---
name: release
description: Run a production readiness gate and release finished work with a tested way back, or stop the harm when production is broken.
disable-model-invocation: true
argument-hint: "[version or target, or what is broken in production]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/trace-matrix.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.mjs" *)
---

# Release, or roll back

Input: $ARGUMENTS

Talk to the user (the Product Owner) in the language they write in.

The plugin lies in `${CLAUDE_PLUGIN_ROOT}`. If that shows a variable and not a path, this is not Claude Code: the plugin is the folder two levels above this file. Write its path instead, and take the input from the message of the user.

**The project's way wins.** Look for it first: a release skill in `.claude/skills/`, "Running it" in `project-brief.md`, the CI configuration, a release script, the last tags. If none exists, work it out with the PO and afterwards offer to record it as a project skill.

Every action that leaves this machine (push, tag, publish, deploy, migration on a shared database) needs the PO's explicit yes. One yes can cover a list you showed.

If production is broken now, jump directly to **It is broken**.

## Production Readiness Gate & Release

1. **Goal & roadmap gate.** Inspect `git log <last tag>..HEAD`. Confirm nothing is uncommitted, no active work file remains open without PO acknowledgement, `.claude/HANDOFF.md` is clean (no half-finished Slice), and every Slice of the target Milestone in `roadmap.md` is `done` with its `REQ-xx` verified. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/trace-matrix.mjs" --dir . --milestone <milestone>` (or without `--milestone` for the full project) to confirm `REQ-xx` traceability and inspect the PO Milestone Demo Bundle. Every open point under "What the Builders Report" goes into the Go/No-Go summary.
2. **Quality & security gate.** Confirm the full check is green on this exact commit (in CI if configured). If `.claude/hooks/forge-test-integrity.mjs` exists and a prior release tag exists (`git describe --tags --abbrev=0`), run `node .claude/hooks/forge-test-integrity.mjs --base <last tag>` and confirm 0 test-weakening or blanket-suppression violations (if no prior tag exists yet, skip with an explicit note). If `.claude/hooks/forge-arch.mjs` exists and `arch` rules are configured, run `node .claude/hooks/forge-arch.mjs` and confirm 0 architectural violations. If `.claude/hooks/forge-ui.mjs` exists and `ui` rules are configured, run `node .claude/hooks/forge-ui.mjs` and confirm 0 UI craft violations. If `.claude/hooks/forge-holdout.mjs` exists, run `node .claude/hooks/forge-holdout.mjs --all` and confirm all hidden PO holdout scenarios pass (or report if none are configured). Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" .` and confirm 0 errors (no tracked/readable secrets, no `gemini-md-unlinked`, no `holdout-unprotected`, no `arch-config-invalid` / `guard-config-invalid` / `test-integrity-config-invalid` / `ui-config-invalid`, no `roadmap-dep-unknown` / `roadmap-dag-cycle` / `roadmap-duplicate-slice`, no placeholders, no open brief questions) and review any `arch-dir-undocumented` or `req-done-untested` drift warnings. Verify changed risk areas (auth, payments, input validation, personal data) have passing tests and no secrets in the diff.
3. **Environment & data gate.** Confirm new env vars or settings exist in the target environment. Any database migration must dry-run on realistic data and stay backward-compatible with the currently running version (expand -> backfill -> switch; remove old columns only in a later release).
4. **Observability & rollback gate (way back first).** Verify error logging and health checks work. Write down the exact rollback command and when to trigger it *before* going forward. If a change cannot be undone, say so and confirm a verified, restorable backup exists.
5. **PO Go/No-Go sign-off.** Show a plain-language summary: what users get (changelog/version), known risks, release steps, rollback command, and how success will be observed in the first minutes. Wait for explicit PO yes.
6. **Execute one step at a time.** Stop immediately at the first surprise.
7. **Verify the real target.** Walk the primary user path from the brief in the deployed target, verify the running version, and inspect logs/errors during the first minutes. A green pipeline only proves artifacts were copied.
8. **Report & reset handoff.** Report what shipped, what you verified, and what to watch. If no further slice is active, set the handoff to `State: idle`: write it to `HANDOFF.draft.md` and run `node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.mjs" --from HANDOFF.draft.md`.

## It is broken

1. **Stop the harm first.** Compare the start of trouble with the last release or config change. If they match, propose rolling back immediately. Otherwise take the smallest action that stops the harm (disable feature flag, pause job, block failing endpoint). Do not rush a forward fix while users are bleeding.
2. **Preserve evidence** before restarting or cleaning up: logs, timestamp, running version, and an example affected record.
3. **Confirm recovery** using the same view that showed the failure. Name any damage already left behind (corrupt records, stuck orders, and how to find them).
4. **Fix the root cause** afterwards via normal `bieber-forge:work`: reproduce, failing test, root fix, normal release.
5. **Add the permanent guard** via `/bieber-forge:learn` so the same failure cannot pass again.
