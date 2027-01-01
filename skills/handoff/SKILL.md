---
name: handoff
description: Show what is open in this project, write down where this session stops so that a new session, another AI tool or another person can go on, or hand the whole project over to a client or a new developer.
disable-model-invocation: true
argument-hint: "[status | client | note for the next session]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/templates/hooks/forge-status.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/handover.mjs" *)
---

# Hand over, or show what is open

Input: $ARGUMENTS

Talk to the user in the language they write in. Write files in English unless the project uses another language.

The plugin lies in `${CLAUDE_PLUGIN_ROOT}`. If that shows a variable and not a path, this is not Claude Code: the plugin is the folder two levels above this file. Write its path instead, and take the input from the message of the user.

Start with `node "${CLAUDE_PLUGIN_ROOT}/templates/hooks/forge-status.mjs" --dir .` It computes the open work, who is on it, branches that are not merged, uncommitted files and the last check from git. It only reads.

## If input is `status`

Tell the user in a few plain lines: what is open, the next step of each, what waits for them, and everything under "Look at" with what you would do about it. Change nothing. Stop here.

## If input starts with `client`

Somebody takes over the whole project: a client, or a developer who was never here. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/handover.mjs" .`, then read [references/client.md](references/client.md) and follow it. Stop after that.

## Otherwise: write down where this session stops

The next one starts without this chat. What is not in the repository is lost.

1. Find the home of the unfinished work:
   - **A file in `docs/work/`** (`.claude/work/` in personal mode) covers it: update that file.
   - **None does, and something is unfinished:** create one in the format below. Small is fine.
   - **A slice of an approved roadmap, or a milestone that waits for its demo:** also update the handoff, as described below.
   - **Nothing is unfinished:** say so, and go on with step 4.
2. In that file, tick only the checks you saw working. Make `## Now` true: the next action with its file and symbol, the state of the check in this session (pass, the exact failure, or not run), what was tried and failed with the reason, and the question that waits for somebody. Never a secret.
3. Facts about the project that came up in this chat and matter later (a rule, a decision, a trap) go into the project brief, `architecture.md` or `AGENTS.md`. Not into the memory of a tool: the other tools cannot read it.
4. Run `forge-status.mjs` again and repair what it says about your file. Release the work with `--release` if you stop here.
5. Offer to commit the work file. It only reaches another computer or person when it is pushed.
6. Answer in at most five lines: what is open, the check, the next step, what waits for the user.

```
# <name>
Status: approved <date>
Branch: <branch>
Paths: <folders and files it may change>

## Asked
> <the request in the original words, who, when>

## Acceptance checks
- [ ] 1. <do this> -> <see that>

## Not wanted
- <what was left out on purpose>

## Now
<next step>
```

**The handoff of the roadmap.** Write `HANDOFF.draft.md` after `${CLAUDE_PLUGIN_ROOT}/templates/files/HANDOFF.md`, at most 80 lines, with `State:` `active`, `blocked`, `milestone_demo` or `idle`. Then run `node "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.mjs" --from HANDOFF.draft.md`. It replaces `.claude/HANDOFF.md`, which stays on this computer, and removes the draft.
