---
name: holdout
description: Author or run hidden PO holdout scenarios kept outside the builder's visibility to prevent test overfitting and verify real product goals blindly.
disable-model-invocation: true
argument-hint: "[create | run | reveal | milestone or slice ID]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.mjs" *)
---

# Hidden PO holdout scenarios

Input: $ARGUMENTS

Talk to the user (the Product Owner) in the language they write in.

The plugin lies in `${CLAUDE_PLUGIN_ROOT}`. If that shows a variable and not a path, this is not Claude Code: the plugin is the folder two levels above this file. Write its path instead, and take the input from the message of the user.

Holdout scenarios are black-box acceptance checks kept outside the normal test tree so builder agents (`bieber-forge:work` or `factory-loop.mjs`) do not overfit to visible test assertions. They are a **guardrail against accidental overfitting and casual reading**—true adversarial isolation against a determined agent with arbitrary shell access requires an OS-level sandbox or a separate user account. They live either:
- **External mode (default — outside the repository workspace):** `~/.bieber-forge/holdouts/<project-id>/`
- **Opt-in shared repo mode:** a folder configured via `apply.mjs --holdout-dir .forge-holdouts` and guarded with `permissions.deny` rules in Claude Code.

## If input starts with `run` or `reveal`

- For blind verification (symptom-only): run `node .claude/hooks/forge-holdout.mjs --all` (add `--slice <ID>` or `--milestone <M>` if named). The installed hook never accepts `--reveal` or `--print-dir`.
- Only when the PO explicitly asks for `reveal`: run `node "${CLAUDE_PLUGIN_ROOT}/scripts/holdout-admin.mjs" --dir . --all` (with optional `--slice <ID>` or `--milestone <M>`).
- Report the pass/fail summary to the PO in plain language. Never copy holdout source code into chat if the same session will keep coding—prefer a separate session for fixing failures.

## Otherwise: author holdout scenarios with the PO

1. Read `project-brief.md` (`REQ-xx`) and `roadmap.md` (`Milestones` and `Slices`).
2. Confirm storage mode in `.claude/forge.json`:
   - **External mode (default):** run `node "${CLAUDE_PLUGIN_ROOT}/scripts/holdout-admin.mjs" --dir . --print-dir` to get the exact hashed external directory (`~/.bieber-forge/holdouts/<project-id>/`).
   - **Opt-in shared repo mode:** author the `.forge-holdouts/` files first (or edit them outside Claude Code), then run `node "${CLAUDE_PLUGIN_ROOT}/scripts/apply.mjs" --dir . --holdout-dir .forge-holdouts` so `permissions.deny` rules lock the folder from builder sessions.
3. For each critical `REQ-xx` or Milestone PO Demo criterion, design 1–3 black-box executable scenarios hitting the public interface (CLI command, exported module function, HTTP endpoint, or rendered page) with adversarial edge cases (duplicate request, unauthorized user, boundary value, empty/invalid input).
4. Write the scenario scripts and `manifest.json` into the holdout directory:
   ```json
   {
     "version": 1,
     "scenarios": [
       {
         "id": "H-01",
         "req": "REQ-02",
         "slice": "S1.1",
         "milestone": "M1",
         "command": "node \"$FORGE_HOLDOUT_DIR/h01.mjs\"",
         "windows": "node \"%FORGE_HOLDOUT_DIR%\\h01.mjs\"",
         "symptomOnFail": "Overlapping booking for the same doctor was not rejected",
         "timeoutSeconds": 60
       }
     ]
   }
   ```
5. Write every `symptomOnFail` as a **pure behavioral symptom** in PO language—never include assertion code, expected internal function names, or file paths.
6. Verify the manifest runs cleanly with `node "${CLAUDE_PLUGIN_ROOT}/scripts/holdout-admin.mjs" --dir . --all` (expect fail before implementation, or pass on an existing baseline).
7. **Strict isolation rule:** Never copy holdout code, assertions, or exact test inputs into `AGENTS.md`, `docs/`, or `.claude/HANDOFF.md`. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" .` and confirm zero `holdout-unprotected` errors.
8. If `.claude/HANDOFF.md` names the holdouts as the next step, write the new text into `HANDOFF.draft.md` and run `node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.mjs" --from HANDOFF.draft.md`.
