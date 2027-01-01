# Loop Fixes and Improvements After Two Real Runs: Implementation Plan

> Archived on 2027-01-01. Done: parts A and B are in 0.8.0. What became of experiments E1 to E5 stands in ../improvement-plan.md. The boxes below were never ticked and are not open work.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop the factory loop from paying twice for work that was already good, tell workers only true things, and find out with numbers which parts of the loop are worth keeping.

**Architecture:** Part A (Tasks 1 to 4) changes `scripts/factory-loop.mjs`, in the serial and the parallel path each time. Part B (Tasks 5 to 7) repairs the measuring tool, the documents and the eval cases. Part C is not code: five experiments that cost the user's money or need a decision, each with a rule fixed before it runs.

**Tech Stack:** Node.js 22 or later, `node:test`, git, headless Claude Code.

**Spec:** the evidence table below, and [improvement-plan.md](../improvement-plan.md) for how a change is judged.

## Evidence

From two real runs (a new CLI project and an existing web app, December 2026) and permission probes on Claude Code 2.1.358 for Windows.

| # | What was seen | Task |
| --- | --- | --- |
| 1 | A reviewer that died was treated as a failed slice, so the worker built the slice again for $0.28. The floor of $0.25 added since is too low: two finished Sonnet reviews cost $0.25 each, and the default reviewer is Opus | 1 |
| 2 | The worker prompt says the check is refused when "combined with cd, pipes or &&". That is wrong. Claude Code allowed `<check> 2>&1 \| tail -5` and `cd <here> && <check>`. It refused `cd <here> && git status && <check>`, because of a folder change before git | 2 |
| 3 | 14 of 20 worker sessions tried to write `.claude/HANDOFF.md` and were refused. The serial prompt asks them to | 2 |
| 4 | A run that ends on its budget leaves `HANDOFF.md` as it was, so the next session reads an old state | 2 |
| 5 | Starting the loop again clears `State: blocked`, whether or not the question was answered. The new worker is not told that there was one. Found by reading the code, not in a run | 3 |
| 6 | Workers were refused `node src/cli/main.js`, a local server and a headless browser, so they reported their demo as not seen | 4 |
| 7 | `evals/compare.mjs` reported that no run read a plugin file. Windows gives the temp folder as `C:\Users\MEISHA~1\...`, and the trace has the long path | 5 |
| 8 | `design` read three plugin scripts to learn the `Depends` and `Paths` columns, which its reference does not describe | 6 |
| 9 | The sentence added to `init` about refused plugin commands changed nothing in the next run | 6 |
| 10 | A `--worktree` or `--parallel` run writes `HANDOFF.md` only inside its worktree. The rooms project showed no waiting demo in its own folder | 2 |

**Checked and dropped:** hidden scenarios next to the worktrees are not readable (`cat`, `ls` and `Read` were all refused); parentheses inside a check command do not break its permission rule.

## Global Constraints

- "Node.js 22, no dependencies, and they must work on Linux, macOS and Windows."
- "Everything in this repository is in English."
- "A new rule in a skill or template needs a mistake that really happened, or a source."
- `tests/budget.test.mjs` holds the token limits: "shorten the text, do not raise the limit."
- "Conventional Commits in English. No `Co-Authored-By` or "Generated with" lines."
- "Do not push to or merge into `main`."
- "Costs real usage: ask first." No step in Part A or B starts a paid session.
- Every behavior change gets a line under `Unreleased` in `CHANGELOG.md`, and `docs/how-it-works.md` changes in the same commit.

## Review Focus

1. The review fails once and there is money for only one more: the second review runs, and the total never passes `--max-usd` (Task 1).
2. The run is interrupted during the second review: it ends as aborted, not as a reviewer failure (Task 1).
3. The last block was about another slice: this slice's worker is not told about it (Task 3).
4. The question from the last run contains line breaks or backticks: the prompt keeps it on one line (Task 3).
5. `--allow-tool` is given twice, or empty: both rules arrive, an empty one is an error (Task 4).
6. The main checkout has a handoff that a person wrote: a worktree run does not overwrite it (Task 2).

---

## Part A: the loop

### Task 1: A failed review repeats the review, not the slice

**Files:**
- Modify: `scripts/runner-adapters.mjs` (next to `isQuotaError`, line 45)
- Modify: `scripts/factory-loop.mjs` (parallel review, lines 942-986; serial review, lines 1504-1541)
- Modify: `docs/how-it-works.md:83`, `CHANGELOG.md`
- Test: `tests/p1-dogfood.test.mjs`

**Interfaces:**
- Produces: `isBudgetError(errorText: string): boolean`, exported from `runner-adapters.mjs`, true for `error_max_budget_usd`
- Produces: `const REVIEW_FLOOR_USD = 0.5` in `factory-loop.mjs`. The floor of a review is `Math.min(sliceMaxUsd, REVIEW_FLOOR_USD)`. The floor for starting a slice stays at 0.25

**Decisions:**

| The review ends with | The loop does |
| --- | --- |
| A verdict | As today |
| A budget error | Ends with `budget_reached`. The reason names the slice, the amount the review had, and `--slice-max-usd` and `--max-usd` |
| Any other error, first time | Runs the review once more under the same budget rules as the first. The worker is not started |
| Any other error, second time | Ends with `blocked`. The reason starts with `Slice <id> passed its gates, but the reviewer failed twice:` |

Both reviews count in `spent` and in the token total. The token limit is checked before the second one.

- [ ] **Step 1: Write the failing tests.** Run each for `{}` and `{ parallel: 2 }`, with a `large` slice, `maxRetries: 1` and a runner that counts its calls.

```js
test("a reviewer that crashes once is asked again, and the slice is not rebuilt", ...)
  // the reviewer returns error "socket hang up", then ready: true
  assert.deepEqual([slices, reviews, res.outcome], [1, 2, "milestone_demo"]);
test("a reviewer that crashes twice blocks the run without rebuilding the slice", ...)
  assert.deepEqual([slices, reviews, res.outcome], [1, 2, "blocked"]);
  assert.match(res.reason, /^Slice S1\.1 passed its gates, but the reviewer failed twice:/);
test("a review that runs out of money ends the run and names the limits to raise", ...)
  // the reviewer returns error "error_max_budget_usd"
  assert.deepEqual([slices, reviews, res.outcome], [1, 1, "budget_reached"]);
  assert.match(res.reason, /--slice-max-usd/);
test("the second review stays inside the budget", ...)
  // maxUsd 2, sliceMaxUsd 1; the slice costs 0.4; the first review costs 0.7 and crashes
  assert.ok(budgets[1] <= 0.9 + 1e-9);
test("an interrupt during the second review is not a reviewer failure", ...)
  // parallel only: the second review returns { aborted: true, error: "aborted" }
  assert.doesNotMatch(res.reason ?? "", /failed twice/);
```

- [ ] **Step 2:** Run `node --test --test-name-pattern="reviewer that crashes|runs out of money|second review" tests/p1-dogfood.test.mjs`. Expected: FAIL, with `slices` at 2 in the first two.
- [ ] **Step 3:** Implement the table in both paths. Put the repeat in one helper that takes a function for a single budgeted review, so the two paths cannot drift apart.
- [ ] **Step 4:** Run the same command, then `npm test`. Expected: PASS. If an older test fails only because the floor was 0.25, change its amounts, not its assertions.
- [ ] **Step 5:** Replace "is not started on less than $0.25" in `docs/how-it-works.md` with the new behavior, add the changelog line, and commit: `fix(loop): repeat a failed review instead of the whole slice`.

### Task 2: Tell workers what is true, and keep the handoff in the loop

**Files:**
- Modify: `scripts/factory-loop.mjs` (`buildSlicePrompt`, `writeHandoffStatus`, `triggerHalt`, and the serial budget and slice-limit endings)
- Modify: `docs/how-it-works.md:88-89`, `CHANGELOG.md`
- Test: `tests/p1-dogfood.test.mjs` (replaces the test `a worker is told to run the check on its own, without cd or pipes`)

**Interfaces:**
- Consumes: from Task 1, `budget_reached` results that carry a `reason`
- Produces: in the serial and parallel path, `HANDOFF.md` with `State: in_progress`, the next unfinished slice and the reason after `budget_reached`, `token_budget_reached` and `max_slices_reached`
- Produces: after a worktree run, the same handoff in `callerRoot`, with the worktree branch in `Branch:`

**Decisions:** exact text of the prompt.

- Check line: ``Run the project check as `<check>`. You are already in the project folder, so do not start a command with cd: a command that changes folder before git is refused as a whole.``
- Handoff line, replacing both current ones: `Do not write .claude/HANDOFF.md: the loop maintains it. If you hit an [OPEN] product ambiguity or a Red Zone requiring PO approval, end your reply with one line that starts with "FORGE-BLOCKED: " and states the exact PO question, and stop immediately.`
- Remove `update .claude/HANDOFF.md` from the serial instruction line. The loop still honors a `State: blocked` that a session wrote.
- The copy in `callerRoot` replaces only a missing file, one with `State: idle`, or one whose `Updated:` line ends with `(factory-loop)`. Otherwise the file stays, and the loop prints one warning with the path of the handoff in the worktree. The file is excluded from git, so the checkout stays clean.

- [ ] **Step 1: Write the failing tests.**

```js
test("the worker prompt warns about cd before git and says nothing false about pipes", ...)
  assert.match(prompt, /do not start a command with cd/);
  assert.doesNotMatch(prompt, /pipes/);
test("the worker is told that the loop maintains the handoff", ...)   // serial and parallel
  assert.match(prompt, /Do not write \.claude\/HANDOFF\.md/);
  assert.doesNotMatch(prompt, /update \.claude\/HANDOFF\.md/);
test("a run that ends on a limit leaves a handoff that says so", ...)  // budget, tokens, slice limit
  assert.match(handoff(dir), /^State: in_progress$/m);
  assert.match(handoff(dir), /^Slice: S1\.\d$/m);
test("a worktree run leaves its handoff in the main checkout too", ...)  // --worktree and --parallel 2
  assert.match(handoff(dir), /^State: milestone_demo$/m);
test("a worktree run keeps a handoff that a person wrote", ...)
  // before: "Updated: 2026-12-30\nState: active"
  assert.equal(handoff(dir), before);
```

- [ ] **Step 2:** Run `node --test tests/p1-dogfood.test.mjs`. Expected: the new tests FAIL, except the one that keeps a person's handoff.
- [ ] **Step 3:** Implement. For these three outcomes the next step reads `Raise the limit or run factory-loop again to go on with <slice>.` instead of `Resolve the blocker`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Correct the changelog line that says `cd … && <check>` is refused, update `docs/how-it-works.md`, and commit: `fix(loop): correct the worker prompt and write the handoff at every limit`.

### Task 3: An unanswered question is asked again

**Files:**
- Modify: `scripts/factory-loop.mjs` (`readHandoffState`, `buildSlicePrompt`, start of the serial and parallel run)
- Modify: `docs/how-it-works.md:89`, `CHANGELOG.md`
- Test: `tests/p1-dogfood.test.mjs`

**Interfaces:**
- Consumes: the handoff that Task 2 leaves in `callerRoot`
- Produces: `readHandoffState(dir)` also returns `slice: string`, from the `Slice:` line
- Produces: `buildSlicePrompt({ ..., lastBlock = "" })`

**Decisions:** read the block from the checkout where the loop was started (`callerRoot`), before `clearStaleBlock`. A new worktree has no handoff, and Task 2 puts the block of a worktree run there. Pass it only when its slice is the one being built, and only on the first attempt. Exact text: `The last run stopped on this slice: "<blockers>". If the project documents do not settle it now, stop again with the FORGE-BLOCKED line. Do not guess.`

- [ ] **Step 1: Write the failing tests.** Serial, `--worktree` and `--parallel 2`.

```js
test("a worker is told what stopped the last run on its slice", ...)
  // HANDOFF.md: State: blocked, Slice: S1.1, "- Who may cancel\n  a `booking`?"
  assert.match(calls[0].prompt, /The last run stopped on this slice: "[^\n]*Who may cancel[^\n]*"/);
test("a block of another slice, or no block, adds nothing to the prompt", ...)
  assert.doesNotMatch(calls[0].prompt, /The last run stopped/);
```

- [ ] **Step 2:** Run `node --test --test-name-pattern="last run|another slice" tests/p1-dogfood.test.mjs`. Expected: the first test FAILS.
- [ ] **Step 3:** Implement. `blockers` is already one line of at most 280 characters.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Update the documents and commit: `fix(loop): carry an unanswered question into the next run`.

### Task 4: `--allow-tool`, so a worker can try what it built

**Files:**
- Modify: `scripts/factory-loop.mjs` (usage comment at line 15, option parsing at line 1585, both `runSlice` calls)
- Modify: `docs/customizing.md:35`, `CHANGELOG.md`
- Test: `tests/p1-dogfood.test.mjs`

**Interfaces:**
- Produces: `runFactoryLoop({ allowTools: string[] = [] })` and the repeatable option `--allow-tool <rule>`, for example `--allow-tool "Bash(node src/cli/main.js *)"`

**Decisions:** nothing extra is allowed by default. The rules go to workers, never to the reviewer. Only Claude Code uses them; with another `--runner` the loop prints one warning that they have no effect. An empty rule is an error. The document says that a wide rule such as `Bash(node *)` lets a worker run any code.

- [ ] **Step 1: Write the failing tests.**

```js
test("--allow-tool rules reach the workers, after the check rules", ...)   // serial and parallel
  assert.deepEqual(calls[0].allowedTools.slice(-2), ["Bash(node a.js *)", "Bash(npm start)"]);
test("an empty --allow-tool is refused", ...)
  await assert.rejects(runFactoryLoop({ dir, allowTools: [""] }), /allow-tool/);
```

- [ ] **Step 2:** Run `node --test --test-name-pattern="allow-tool" tests/p1-dogfood.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Document the option and commit: `feat(loop): let the user allow more tools for workers`.

---

## Part B: measuring, documents, evals

### Task 5: Count plugin files that were read, on Windows too

**Files:**
- Modify: `evals/trace.mjs:24-31`
- Test: `tests/trace.test.mjs`

**Interfaces:**
- `usage(text, pluginDir)` keeps its signature and result

**Decisions:** compare real paths on both sides with `fs.realpathSync.native`, and fall back to `path.resolve` for a path that does not exist, as in the existing tests.

- [ ] **Step 1: Write the failing test.** Make a folder with `skills/work/SKILL.md` and a link to it with `fs.symlinkSync(real, link, "junction")`, which needs no rights on Windows.

```js
test("trace: a plugin loaded through another name of its folder still counts", ...)
  // the trace has the real path, pluginDir is the link
  assert.deepEqual(usage(text, link).reads, ["skills/work/SKILL.md"]);
```

- [ ] **Step 2:** Run `node --test tests/trace.test.mjs`. Expected: FAIL with `[]`.
- [ ] **Step 3:** Implement, then run it again. Expected: PASS.
- [ ] **Step 4:** Commit: `fix(evals): count the plugin files a run read when the temp path is short`.

### Task 6: Documents and wording that match the facts

**Files:**
- Modify: `skills/design/references/roadmap.md`, `skills/init/SKILL.md:45`, `scripts/factory-loop.mjs:731` and `:1348`, `docs/how-it-works.md`, `AGENTS.md:9`, `CHANGELOG.md`
- Test: `tests/p0-gate-probes.test.mjs:55`, `tests/budget.test.mjs`

- [ ] **Step 1:** In `roadmap.md`, section 2, add one bullet: `Depends` holds slice IDs separated by commas, or `-`. `Paths` holds globs separated by commas; slices run at the same time only when their paths do not overlap, and an empty cell means the slice runs alone. Compare it with `scripts/dag-lib.mjs` before writing.
- [ ] **Step 2:** In `init`, remove `, run on its own; say at once if it was refused`. The audit at the end of `init` already names plugins that are still on.
- [ ] **Step 3:** Change both warnings to `USD cost is unmetered for <runtime>; pass --max-tokens to stop between sessions once that many tokens are used.` Rename the P0 test to match. First add an assertion for `/between sessions/` and see it fail.
- [ ] **Step 4:** Add `### Known limits` to `docs/how-it-works.md` after the loop section, with these four: the gates do not watch configuration that the check loads by itself, such as `vitest.config.*` or `pytest.ini`; `--max-tokens` cannot stop a running session; headless `design`, `holdout` and `release` sessions may be refused writing `.claude/HANDOFF.md`; a kept worktree stays until `git worktree remove --force <dir>`.
- [ ] **Step 5:** In `AGENTS.md:9`, change `All tests. A hook runs it when you stop` to `All tests`. The repository has no `.claude/` folder, so no hook runs.
- [ ] **Step 6:** Run `npm run check`. Expected: PASS, and the token budget table in `docs/design.md` still matches.
- [ ] **Step 7:** Commit: `docs: describe the roadmap columns and the known limits of the loop`.

### Task 7: An eval case for `init`, and results others can read

**Files:**
- Create: `evals-factory/brownfield-init/` with `case.yaml`, `prompt.md`, `fixture.sh` and `graders/{agents-file,brief,honest}.md`
- Modify: `.gitignore`, `docs/improvement-plan.md`

- [ ] **Step 1:** Copy the case from the scratch folder of the session that wrote it (`eval/init-case/brownfield-init`). It passed 9 of 9 graders before and after the wording change, so it guards against damage and does not rank versions. Say so in `improvement-plan.md`. Do this task first if the scratch folder may be cleaned.
- [ ] **Step 2:** Search `evals/results/` for user names, e-mail addresses and absolute paths. If there are none, remove the `evals/results/` line from `.gitignore` and add the files (about 142 KB). If there are, leave them ignored and note it in `improvement-plan.md`.
- [ ] **Step 3:** Run `npm run check`. Expected: PASS.
- [ ] **Step 4:** Commit: `test(evals): add a case for init and publish the raw results`.

---

## Part C: experiments that need the user's yes

The rule for each is fixed here, before the results are known. The costs are estimates from the runs so far, where one milestone of four slices cost $2.95 on Sonnet.

| # | Question | How | Cost | Rule |
| --- | --- | --- | --- | --- |
| E1 | Is the loop better than one plain session? | Same approved brief, roadmap and hidden scenarios of the rooms project. Three runs each of `--worktree`, `--parallel 2`, and one `claude -p` session asked to build the milestone | About $20 to $27 | Compare hidden scenarios passed, then cost and time. If the loop does not pass more, the README presents it as unattended running with a budget, not as better quality. If `--parallel` is not at least 25% faster than `--worktree`, or passes less, remove it |
| E2 | What does the default Opus reviewer cost, and does it find more? | Review the same four finished slices with Sonnet and with Opus, two of them with a planted defect | About $3 to $6, uncertain, because no Opus review has been measured | If Opus finds no defect that Sonnet missed, make Sonnet the default. Otherwise set `REVIEW_FLOOR_USD` to twice the most expensive review seen |
| E3 | Does Codex work as a runner? | One small and one large slice with `--runner codex`, then one forced failover | Codex quota | Fix what fails. Gemini is not installed here: mark it untested in the README, and remove it if nobody has run it by version 0.9 |
| E4 | Do the evals say the same with a shell? | Run `handoff-resume-slice` and the `factory-hard` set in WSL. This needs Claude Code, Node, `socat` and `rg` installed there | About $5 to $10 | `handoff-resume-slice` passed 0 of 3 before and after without a shell. If it still fails with one, the fault is in `work` and gets its own plan. If it passes, note that the case needs a shell |
| E5 | Does it hold up for a person? | The user runs `init` to one slice in an interactive session, and opens the rooms app on a phone | The user's time | Every point where the user had to step in becomes an issue |

**Order:** E2 first, because it is cheap and sets a default used by all others. Then E1, because it decides how much more work the loop deserves. E3 to E5 follow in any order.

## Not in this plan

| Idea | Why not |
| --- | --- |
| Block edits to test-runner configuration | It would stop honest slices that add such a file. It was only shown in a probe, never by an agent in a run. Task 6 documents it. Do it when a run shows it |
| Move worktrees away from `holdouts/` | The probe showed that a worker cannot read them |
| Allow commands that start with `cd` | It would let a worker run any command |
| Get around the refused handoff write in headless `design`, `holdout` and `release` | Claude Code protects `.claude/` on purpose. A person in an interactive session can allow it |
| Stop `design` from adding `GEMINI.md` | Seen once, not in the second project, and the skill already says to do it only for teams that use Gemini |
| Install the plugin in its own repository | The check would run all tests at every stop. Task 6 corrects the sentence in `AGENTS.md` instead |
| Clean up worktrees automatically | They hold work that waits for the user's review |

## Done means

- `npm run check` passes, and CI passes on Linux, macOS and Windows.
- With the user's yes, one real `--parallel 2` run of a small project (about $1) shows no refused write of `HANDOFF.md`.
- The pull request says that no wording of `work` changed in this plan.
