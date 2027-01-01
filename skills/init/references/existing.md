# The short path for an existing project

Goal: after one round of questions, whoever opens this project finds the facts, the open work, and a check that a machine runs. No interview and no project brief: the code and the documents already say most of it.

## A. Look, without asking

1. Read the README, the instruction files, the CI configuration, the main entry points and the last 30 commits.
2. Run `node "<plugin>/scripts/docs-map.mjs" . --all`. It suggests what became of each plan. That is a guess with a reason: before you show it, compare each plan that decides something with the code or the commits. "Open" is the guess that is wrong most often. For work that was taken out again, read the whole message of that commit (`git log --format="%h %s%n%b" -- <file>`), not only its first line. A plan is dropped only when somebody wrote so. Work that was taken out and is still wanted is open. If nobody wrote it down, it is unclear.
3. Find the check. Candidates are `commands` in the scan, those of CI first. Read the script behind each. Run the one that proves most, writes nothing into the project and touches no shared database or service, and note how long it takes. If it fails today, find the part that passes, and write the failures down.
4. Note what an agent would get wrong here and no file says: a command that does more than its name (read it, do not run it to find out), a second way to do the same thing, a folder that looks used and is not. At most five, each with the file that shows it. None is a valid answer.

## B. One proposal, one yes

Show it in one message, in this order, and leave out what is empty:

1. **The project today,** at most ten lines: what it does and for whom, what works, what fails, what is risky.
2. **Plans and documents.** One list of finished and dropped plans that go to `docs/archive/`, and of open ones that go to `docs/work/`, each with its reason. Then the unclear ones, each with your recommendation. Nothing is deleted.
3. **The setup.** One row for each file, rule and hook, with the fact that calls for it. Read [setup.md](setup.md) and [house-rules.md](../house-rules.md) for it, and drop every row without a fact.

4. **What a project of this size still lacks:** at most two points from `baseline`, as [setup.md](setup.md) says.

Then ask at most four questions in one round, each with your recommendation. Leave out what is answered:

- Shared or personal, as in stage 2 of the skill.
- Which folders need a person's yes before a change? Start from `riskFolders` in the scan and keep it narrow: login, permissions, money, personal data, migrations.
- Which AI tools are used here besides Claude Code? Only if the scan or the folders hint at one. Codex and Antigravity can run the same hooks.
- The unclear plans.
- What does everybody who is new here get wrong? An open question, and the only one that no file can answer.

Missing git and other process plugins (stage 2 of the skill) belong into the proposal too. Done when the user agreed. They may cut anything. Write nothing before that.

## C. Put the plans in order

First run the two commands at the end of stage 2 of the skill, as far as they apply: `--prepare` hides a personal setup from git.

Move documents only in shared mode. In a personal setup they belong to somebody else: move nothing, and say where the open work lies. If the team has its own home for plans and uses it, keep it: set `"docs": { "work": ..., "archive": ... }` in `.claude/forge.json` and name the same folders in `AGENTS.md`.

1. Look at `git status`. If documents have changes that are not committed, say so and ask before you touch them. If the user works with branches, do this on a branch of its own.
2. Move with the script. It corrects links in both directions, overwrites nothing, and moves nothing if one file is in the way:

   ```
   node "<plugin>/scripts/docs-move.mjs" --dry-run <finished plans>
   node "<plugin>/scripts/docs-move.mjs" <finished plans>
   node "<plugin>/scripts/docs-move.mjs" --to docs/work <open plans>
   ```

   Read `stillNamed` and `linksToEmptiedFolders` in the output. Correct those that lead somebody, and leave history as it is.
3. Write one line with the result below the title of each archived plan. Each open one gets a section `## Now` with the next step, taken from the code and the commits, not from the boxes of the plan.

## D. Write and prove

Follow stages 6 and 7 of the skill, with these differences:

- Aim for 60 lines in `AGENTS.md`, never over 80. There is no brief, so delete the link to it and the sentence about its table, and write goal, domain rules and risky areas into `AGENTS.md` itself, as far as you know them. What nobody answered stays out.
- An `AGENTS.md` or `CLAUDE.md` that exists is completed, not replaced. Show the change as a diff first. When you correct a fact that is out of date, search for it in the other documents too: a number of tests or a state often stands in several. Correct all of them, or name those you left.
- Known failures go into the last message and, if an agent would trip over them, into one line of `AGENTS.md`.
- Run `node .claude/hooks/forge-status.mjs` at the end. It has to name the open work with its next step.

## E. Hand over

As in stage 9 of the skill, without the line about `/bieber-forge:design`. Say also what this path left out: nobody wrote down goals, requirements and success checks. When a large new part is planned, `/bieber-forge:init full` adds them, and `/bieber-forge:design` needs them.
