---
name: holdout
description: Author or run hidden PO holdout scenarios kept outside the builder's visibility to prevent test overfitting and verify real product goals blindly.
disable-model-invocation: true
argument-hint: "[create | run | reveal | milestone or slice ID]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" *)
---

# Hidden PO holdout scenarios

Input: $ARGUMENTS

Talk to the user (the Product Owner) in the language they write in.

Holdout scenarios are black-box acceptance checks that the implementing agent (`bieber-forge:work` or `factory-loop.mjs`) **cannot read or edit**. They live either:
- **External mode (default — invisible to Claude Code, Codex, and Antigravity):** `~/.bieber-forge/holdouts/<project-id>/`
- **Opt-in shared repo mode:** a folder configured via `apply.mjs --holdout-dir .forge-holdouts` and locked with `permissions.deny` rules.

## If input starts with `run` or `reveal`

- Run `node .claude/hooks/forge-holdout.mjs --all` (add `--slice <ID>` or `--milestone <M>` if named; add `--reveal` ONLY when the PO asked for `reveal`).
- Report the pass/fail summary to the PO in plain language. Never copy holdout source code into chat if the same session will keep coding—prefer a separate session for fixing failures.

## Otherwise: author holdout scenarios with the PO

1. Read `project-brief.md` (`REQ-xx`) and `roadmap.md` (`Milestones` and `Slices`).
2. Confirm storage mode in `.claude/forge.json`:
   - **External mode (default):** run `node .claude/hooks/forge-holdout.mjs --print-dir --reveal` to get the exact hashed external directory (`~/.bieber-forge/holdouts/<project-id>/`).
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
6. Verify the manifest runs cleanly with `node .claude/hooks/forge-holdout.mjs --all --reveal` (expect fail before implementation, or pass on an existing baseline).
7. **Strict isolation rule:** Never copy holdout code, assertions, or exact test inputs into `AGENTS.md`, `docs/`, or `.claude/HANDOFF.md`. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" .` and confirm zero `holdout-unprotected` errors.
