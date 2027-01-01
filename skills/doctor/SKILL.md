---
name: doctor
description: Audit the agent setup, the order of the plans and the factory artifacts of a project for dead references, scattered plans, stale handoffs, unmapped requirements, missing checks, and readable secrets, then fix what the user approves.
disable-model-invocation: true
argument-hint: "[questions]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/scan.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/trace-matrix.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/docs-map.mjs" *)
---

# Check the setup and factory hygiene

Input: $ARGUMENTS. If it is `questions`, read [references/questions.md](references/questions.md) and do only that.

Talk to the user in the language they write in.

The plugin lies in `${CLAUDE_PLUGIN_ROOT}`. If that shows a variable and not a path, this is not Claude Code: the plugin is the folder two levels above this file. Write its path instead, and take the input from the message of the user.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/audit.mjs" .` It only reads. `mode` says if the setup is shared or personal. If it is `null`, this project was never set up: offer `/bieber-forge:init`, which has a short path for existing projects, or go on with the steps below if the user only wants advice.
2. Inspect what a script cannot judge. Read the instruction files, `architecture.md`, `design-system.md`, `roadmap.md`, and skills, and mark a line when:
   - it is no longer true: compare with the code. Read a command before you run it: one that writes into the project, or reaches a shared or live system, is judged from its script and not run
   - it repeats what the code already shows, or what any good agent does anyway
   - a machine (linter, type check, test, boundary check) could enforce it
   - it contradicts another doc or rule
3. **Factory drift findings (`audit.mjs` warnings):**
   - `handoff-stale` / `handoff-too-long`: propose running `/bieber-forge:handoff` to refresh and compact `.claude/HANDOFF.md` under 80 lines.
   - `roadmap-req-orphan`: show which `REQ-xx` IDs in `project-brief.md` have no Slice in `roadmap.md` and ask the PO whether to map or defer them.
   - `factory-doc-unlinked`: propose linking `architecture.md`, `design-system.md`, or `roadmap.md` in `AGENTS.md` (shared) or `CLAUDE.local.md` (personal).
   - `work-file-stale`: move lasting decisions to `architecture.md` or `project-brief.md` and propose moving finished or abandoned files from `docs/work/` (or `.claude/work/`) to the archive with `docs-move.mjs`, with one line about the result.
   - `status-not-named`: the setup is older than `forge-status.mjs`, so no agent looks for open work. Propose the section "Start and stop" of `${CLAUDE_PLUGIN_ROOT}/templates/files/AGENTS.md`, and take out an older section that says the same in another way.
   - `plan-scattered`, `plan-done-but-open`, `plan-status-unknown`, `doc-unreachable`: run `node "${CLAUDE_PLUGIN_ROOT}/scripts/docs-map.mjs" . --all` and put the plans in order the way `init` does. Read `${CLAUDE_PLUGIN_ROOT}/skills/init/references/existing.md` for it, step 2 of part A and the whole of part C (`<plugin>` there is `${CLAUDE_PLUGIN_ROOT}`). One list of the clear cases for one yes, the unclear ones with a recommendation each, and nothing is deleted. Link a document that is still true from `AGENTS.md` or from one it links, instead of moving it.
   - `dead-command`, `doc-dead-link`: find what replaced the command or the file in the commits, and propose that. If nothing did, propose to delete the line.
   - `baseline-missing`: what a project of the agreed size still lacks. Propose at most two points now, the most useful first. What the user does not want is noted with `apply.mjs --decline "<point>=<reason>"`.
   - `holdout-unprotected`: run `apply.mjs --dir . --holdout-dir <dir>` so `permissions.deny` blocks the builder from reading or editing repo holdout scenarios (or switch to `--holdout external`).
   - `mcp-bloat`: show which MCP servers add upfront schema token tax or duplicate local CLI tools (`git`, `github`, `filesystem`, `shell`), and propose disabling unused ones in project settings.
   - `cache-buster-in-instructions`: move volatile timestamps, commit SHAs, or `## Current Status` / `## Now` blocks out of `AGENTS.md`/`CLAUDE.md` into `.claude/HANDOFF.md` so prefix prompt caching hits cleanly.
   - `unscoped-rules-bloat`: add `paths:` frontmatter to `.claude/rules/*.md` files that only apply to one area, or move reference detail into `docs/`.
   - `gemini-md-unlinked`: run `apply.mjs --dir . --gemini` (shared mode) or add `@AGENTS.md` to `GEMINI.md` so Gemini CLI / Antigravity reads project instructions.
   - `arch-dir-undocumented`: document the new source subdirectory in `architecture.md`, add a specific rule in `.claude/forge.json -> arch.layers`, or exclude it in `arch.ignore`.
   - `req-done-untested`: add tests for the done slice (a holdout scenario counts only after it passed in a loop run) and verify coverage with `node "${CLAUDE_PLUGIN_ROOT}/scripts/trace-matrix.mjs" --dir .`.
4. **No check is wired:** find the command that proves the project works, run it, and offer to wire it only if it passes: `node "${CLAUDE_PLUGIN_ROOT}/scripts/apply.mjs" --dir . --check "<command>"` (with `--mode shared` or `--mode personal` if `mode` is `null`; ask which). Then break something on purpose in a file without uncommitted changes, run `echo "{}" | node .claude/hooks/forge-check.mjs`, see exit code 2, and undo it.
5. **Hooks are older than the plugin, or git does not run the gate (`node .claude/hooks/forge-status.mjs` says so):** run `apply.mjs --dir . --dry-run`. If it reports hook files as `create` or `update`, offer to run it for real. Show its `warnings` to the user.
6. Compare `project-brief.md` with what the project has become. A goal or rule that changed is a question for the PO, not a silent edit.
7. Report errors first, then plans that are not in order, factory drift, and lines to delete or move. For each: the file, the problem, the fix. Prefer deleting to adding. Say which files belong to the team.
8. Change only what the user approves, run `audit.mjs` again, and show the result.
9. If the documents changed much, or agents keep getting this project wrong, offer `/bieber-forge:doctor questions`: a fresh agent answers questions about the project, and its mistakes show what the documents lack. It costs a session.

If the setup is clean, say so in one sentence and stop.
