# Improvement Plan

**Goal:** Bieber Forge scores higher than plain Claude Code and than each popular plugin, shown on cases that were not used to design the change.

**Architecture:** What must always happen moves from a skill that the model may not load to small hooks that run at the moment it matters. The skill `work` stays for large and vague work. Every change is first a variant that only the benchmark loads, and reaches the plugin only when its numbers say so.

**Tech stack:** Node.js 22 without dependencies, Claude Code hooks, `claude plugin eval` through `evals/compare.mjs`.

**Spec:** the goal above and [design.md](design.md). The numbers are in [design.md](design.md#what-the-evals-show) and in `evals/results/haiku-3268d35/`.

## Global constraints

- Scripts and hooks: Node.js 22, no dependencies, Linux, macOS and Windows.
- A session pays at most 300 tokens before any work. A hook that only speaks when a file is edited does not count here, and has its own limit: 200 tokens for each message.
- No dependency on another plugin.
- A hook never blocks an edit and never fails a turn. When it cannot do its job it says nothing.
- A new rule needs a mistake that happened, or a source.
- Every benchmark stage spends the user's money. Ask before it starts.

## What the data says

| Finding | Number | So |
| --- | --- | --- |
| `work` does not start | 7 of 36 runs that change behavior. The first tool call is almost always a search or a read | Better wording alone has failed twice. Do not rely on a skill for what must happen |
| The same misses hit all contenders | Test that pins the old behavior 8 of 9, shared parser 7 of 9, old API client 7 of 9, shared cache 6 of 9 | These are changes made without asking who else uses the code. A plugin that shows this wins where nobody does |
| References are rarely opened | At most 2 of 7 runs in which `work` started | What is always needed belongs where it cannot be skipped |
| Vague requests need a skill | Superpowers 100% when its interview started (2 runs), 50% when not (1) | For this case the start rate is the problem |
| Whether `work` helps | Too few starts to tell | Answer this first |
| Noise | With 39 runs a contender, a difference under about 8 points can be chance. With 100 runs, about 5 | The 4 points we have over no plugin mean nothing yet |

The samples behind these are small. They choose what to try, they prove nothing.

## Review focus

- A project without git, or a very large one: the hook still answers within 2 seconds or stays silent.
- A path with spaces or Vietnamese letters, and Windows separators: the same result as a plain path.
- Common file names such as `index.js`: no list of hundreds of unrelated files.
- The same file edited ten times: one message, also after the context was compacted.
- Broken input to the hook: exit code 0, no output, the edit is untouched.

## Tasks

### Task 1: A measure that can decide

Do this before any change to the plugin, so that no case is written to fit a change.

**Files:**
- Modify: `evals/compare.mjs`, `tests/compare.test.mjs`
- Create: `evals-holdout/<name>/` (8 cases), `evals-holdout/README.md`. Not inside `evals/`, where `claude plugin eval` would find them by default

**Interfaces:**
- Produces: `--plugin <name>=<folder>[+<overlay>]` copies the folder, then the overlay on top. `--set dev|holdout` chooses the cases, `dev` by default.

- [x] Test `overlayPlugin(target, spec)`: files of the overlay win, files only in the folder stay. Then write it.
- [x] Write 8 holdout cases with graders that check behavior and not method. They are not read while a change is designed.
- [ ] Replace them with cases from real repositories and real bug reports, when there are some.
- [x] Split the graders of `bug-shared-cause`, so that one decision counts once.
- [x] Run `npm test`. Expected: all pass.

### Task 2: Does `work` help when it starts?

**Files:**
- Create: `evals/variants/remind/hooks/hooks.json`, `evals/variants/remind/hooks/remind.mjs`

**Interfaces:**
- Produces: a `SessionStart` hook that adds one line: before you change code, use the skill `bieber-forge:work`.

- [x] Write the hook, then check by hand that it prints valid JSON.
- [ ] Run no plugin and `forge=.+evals/variants/remind` together on the 13 dev cases, 5 runs, Haiku (130 runs, about $4.60). The graders changed in Task 1, so older numbers do not compare.
- [ ] Read the result with this table.

| Result | Meaning |
| --- | --- |
| Starts in 9 of 10 runs and scores 8 points or more above no plugin | The method works. Keep the line as a candidate |
| Starts, and scores like no plugin | The method does not help this model. Task 5 cuts it |
| Does not start | A line is not enough. Only Task 3 can help on this model |

### Task 3: Show who else uses the code

The change that no contender has. After the first edit of a source file, the agent is told which other files use it.

**Files:**
- Create: `evals/variants/impact/hooks/hooks.json`, `evals/variants/impact/hooks/impact.mjs`
- Test: `tests/impact.test.mjs`

**Interfaces:**
- Produces: `importers(root: string, file: string): string[]`, project files that import or include `file`, relative to `root`, at most 10, sorted.
- Produces: a `PostToolUse` hook for `Edit|Write`. Input: `tool_input.file_path`, `session_id`, `cwd`. Output: `hookSpecificOutput.additionalContext`, once for each file and session.
- The message names the files and asks: for each, does it need the same change, or does it depend on the old behavior? Say which in the report.

- [ ] Tests, each seen failing first: finds an ES import and a `require`, finds nothing for a file nobody uses, ignores a file outside the project and a file that is not code, speaks once for each file, survives broken input, handles a path with a space.
- [ ] Write `importers` with `git grep`, and a folder walk without git. Stop after 2 seconds.
- [ ] Confirm in one trace that the model receives the message. The documentation was only read in part.
- [ ] Run `forge=.+evals/variants/impact` like Task 2. Wanted: the four shared misses fall below 4 of 9, and no case gets worse beyond the noise.

### Task 4: Say the risk at the moment of the edit

Only if Task 3 shows that a message after an edit changes what the model does.

**Files:**
- Modify: `evals/variants/impact/hooks/impact.mjs`, `tests/impact.test.mjs`

**Interfaces:**
- Consumes: the risk pattern of `scripts/scan.mjs`, copied, because hooks import nothing from `scripts/`.
- Produces: for a file whose path or content matches money, login, permissions, personal data or migration, at most 3 lines of the matching row of `skills/work/references/risk.md`.

- [ ] Test that a payment file gets the money lines and a plain file gets none. Then write it.
- [ ] Run the cases `refund-money`, `law-against-request`, `report-house-rules`, `field-becomes-list`, 5 runs.

### Task 5: Cut what does not help

**Files:**
- Modify: `skills/work/SKILL.md`, `skills/work/references/*.md`, `docs/design.md`

- [ ] Move into `SKILL.md` what a reference holds that a case missed although the skill started. Keep the budget test green by removing as much as you add.
- [ ] Remove each part whose removal changes no result, one at a time.
- [ ] If neither Task 2 nor Task 3 lifts the score 8 points above no plugin, reduce `work` to the acceptance checks and the work file, and say so in the README.

### Task 6: Put the winners into the product

**Files:**
- Create: `hooks/hooks.json` and the chosen scripts, or their copies under `templates/hooks/`
- Modify: `tests/budget.test.mjs`, `docs/design.md`, `docs/how-it-works.md`, `README.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`

Where a winning hook lives is the user's decision, because it breaks or keeps a rule of the design:

| Place | For | Against |
| --- | --- | --- |
| In the plugin | Works in every project at once. This is what the benchmark measured | Runs in projects that never asked for it |
| Copied into the project by `init` | Only set-up projects. Teammates get it too | Nothing changes before `init` |

Recommended for the edit hook: in the plugin, because it costs nothing until a file is edited.

- [ ] Ask the user, then move the code and turn the budget test "no hooks in the plugin" into the limit of 200 tokens for each message.
- [ ] Raise the version to 0.3.0.

### Task 7: The gate

- [ ] Run no plugin, Forge, Superpowers, feature-dev, Ponytail and the skills of Matt Pocock on dev and holdout, 5 runs, Haiku. Then Forge, Superpowers and no plugin on Sonnet, and the hard cases on Opus.
- [ ] Run shell commands on a machine where the sandbox starts, so that tests can run.

The README may say "better" only when all hold, in two rounds:

- Forge is at least 8 points above no plugin and above each contender on the holdout cases, or 5 points with 100 runs or more.
- No case is below no plugin beyond the noise.
- A medium task costs at most 15% more than without the plugin, a small one nothing.

If this is not met, publish the table as it is.

## Order and cost

| Stage | Tasks | List price | Ends with |
| --- | --- | --- | --- |
| A | 1 and 2 | about $4.60 | Whether the method helps |
| B | 3 | about $2.30 | Whether showing other users of the code wins |
| C | 4 and 5 | about $5 | A plugin without dead weight |
| D | 6 and 7 | about $40 to $70 | A release, and a claim or none |

Stop after each stage and decide with the numbers.
