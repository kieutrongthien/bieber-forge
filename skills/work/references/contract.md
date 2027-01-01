# The work file, roadmap slices, and handoff

Use this protocol for: any Slice from `docs/roadmap.md` (or `.claude/roadmap.md`), an active `.claude/HANDOFF.md`, any Large/risky task, or an existing file in `docs/work/` (`.claude/work/` in personal mode).

## Two paths: Roadmap Slice vs Ad-hoc Large Task

1. **Roadmap Slice (autonomous execution):** Only when `roadmap.md` has `Status: approved`:
   - Resume the active Slice from `.claude/HANDOFF.md` first (if present), or pick the next `todo` Slice whose dependencies are `done`.
   - Derive `docs/work/<slice>.md` directly from the approved `REQ-xx` IDs and PO Demo Criteria—do **not** pause for per-slice PO approval.
   - If `roadmap.md` is still `Status: draft`, stop and ask the PO to approve `/bieber-forge:design` before coding.
   - Execute Slice by Slice autonomously through the Milestone. Pause only for: genuine `[OPEN]` product ambiguity, a Red Zone / irreversible action, a hard blocker after 2 failed attempts, or the **Milestone PO Demo Gate**.
   - **Greenfield `S1.1`:** Scaffold the chosen stack from `architecture.md`, set up tests/lint/types and CI, set `"check": { "command": "..." }` in `.claude/forge.json` (or `.claude/forge.local.json` in personal mode; if that edit is refused, ask the user to run `/bieber-forge:doctor`), and prove `.claude/hooks/forge-check.mjs` fires (deliberate break -> exit 2 -> restore -> exit 0) before marking `S1.1` done. Commit it as `feat(S1.1): ...`. `factory-loop.mjs` needs a committed check, so it starts at `S1.2`.
2. **Ad-hoc Large Task (outside roadmap):** Write `docs/work/<name>.md` as `Status: draft`, read the code each slice touches, present options if two sensible paths exist, and ask one question: **is this right?** Wait for PO approval before building.

## Work file format

```
# <Slice ID or task name>
Status: draft | approved <date> | done
Branch: <branch>
Paths: src/auth/, tests/auth/
Requirements: REQ-01, REQ-02

## Asked
> <the request in the original words, who, when>

## Why
Two or three sentences: who needs it, what changes afterwards.

## Not wanted
- <what was left out on purpose, or must not change>

## Acceptance checks
- [ ] 1. [REQ-01] <do this> -> <see that>

## Decisions
- <choice and reason in half a sentence; mark assumptions>

## Slices
- [ ] 1. <a vertical path that can be used> (checks 1, 2)

## Now
<the exact next step, what was tried and failed, and anything a new session would trip over>
```

Keep it under 1–2 pages, no boilerplate code. The file is read by other tools and people who were not in this chat: what they need stands in it, not in your memory. A git gate compares each commit with `Paths` and names what lies outside. If that file belongs to the work, add it to `Paths`. If nobody asked for it, leave it out.

## When a wish changes

An old wish beside a new one is how two tools build two different things. If the request contradicts the brief or a work file, say what it changes and ask if that is meant. After the yes, before any code: correct the requirement in the brief, so that only the new wish stands there, and add a row with date, before, now and who decided to its table `## Changed`. Then run `node .claude/hooks/forge-status.mjs`: it names open work that was agreed before. Correct its checks, and write "change of <date>" into its decisions. Without a brief, quote the new request with its date under `Asked`, and move the old wish to `Not wanted`.

## While you build & handoff discipline

- On starting, run `node .claude/hooks/forge-status.mjs --claim <work file>` if it exists. If it names another tool or session on the same work, stop and ask.
- Keep `Now` true after each green sub-slice, when blocked, and after 2 failed attempts, and commit the file with the code. `forge-status.mjs` and the next session read it.
- `.claude/HANDOFF.md` is for roadmap slices and milestones only. To update it, write `HANDOFF.draft.md`, then run `node .claude/hooks/forge-handoff.mjs --from HANDOFF.draft.md`, alone and exactly like this. Inside `factory-loop.mjs`, leave it to the loop.
- On starting a Slice: mark it `in_progress` in `roadmap.md` and update `.claude/HANDOFF.md`.
- One vertical sub-slice at a time; never start the next while the check is red.
- Tick an acceptance check only after seeing it work, noting what you saw. Never soften approved check text without asking the PO.
- On Slice completion: move lasting decisions to `architecture.md` or `project-brief.md`, record new pattern exemplar paths in `architecture.md`, mark the Slice `done` in `roadmap.md`, delete `docs/work/<slice>.md`, and update `.claude/HANDOFF.md` to the next Slice (or `State: milestone_demo` / `idle`).
- On completion of ad-hoc work: `Status: done`, move the file to `docs/archive/` (`.claude/archive/`), and write one line below the title about what became of it.

## Continuing in a new session or another agent

Run `node .claude/hooks/forge-status.mjs` (or read `docs/work/`, `.claude/HANDOFF.md`, `git status` and the last commits). Run the project's check before changing code—trust real check output over ticks. Resume at `Now`, or at `Exact Next Step` of an active handoff.

## Milestone PO Demo Gate

When the last Slice of a Milestone finishes:
1. Run the full check and ensure every Slice in the Milestone is `done`.
2. Present a plain-language **PO Milestone Demo Report**:
   - **Requirement Coverage Table:** `REQ-xx` | Slice | Proof (test / live run / screenshot) | Status
   - **How to Try It:** Exact steps, URL, or user flow for the PO
   - **Known Limits & Trade-offs:** Honest gaps or deferred items
3. Set `.claude/HANDOFF.md` to `State: milestone_demo` and wait for PO sign-off before starting the next Milestone.
