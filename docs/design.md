# Design

## Goal

**Whoever opens a project, a person or any AI tool, gets the same correct facts and does what was asked.** From the first request to the handover, in a new project and in a half-finished one.

It is for developers who build products for companies and clients with AI, often with two or three tools and several accounts on one project. Each of these tools has its own memory and its own guards. So:

- **The project carries the truth,** not a chat and not the memory of an account.
- **The guard sits in git,** the one thing that all tools, accounts and people go through.
- **Every larger change belongs to a written request:** the original words, the checks, and what is not wanted.
- **It works for somebody who never installed this plugin.**

Scoring higher than other plugins is not a goal. It was one until 0.8 and helped no project. The yardstick is real projects, before and after: right answers of a new session about the project and its open work, fixes of things that were just changed, tokens and time. The [plan](work/v0.9-clear-projects.md) has the targets. The evals stay as a guard against damage: a change must not make a case worse beyond the spread between runs, and small work must cost next to nothing extra.

## The method

**Agree on acceptance checks, build in slices, prove by running, and let the risk decide how much of that a task gets.**

| Method we looked at | What the evidence says | What we do |
| --- | --- | --- |
| Full process for every task | In a [test of 42 issues in Codex](https://www.randalolson.com/2026/12/12/superpowers-plugin-coding-agent/), Superpowers changed the solve rate from 53.8% to 52.3%, which is within the noise, and raised the mean cost from $1.03 to $1.94 and the time from 7.3 to 13.9 minutes (as read on 1 January 2027; the page has been corrected since our first version) | Process by size. Small work gets none |
| A spec before code | [50 Python tickets](https://uvik.net/blog/spec-driven-development-benchmark/): features merged at 80 to 90% with a spec and 60% without. Bug fixes and refactors gained nothing | A one-file contract, for large or vague work only |
| Test-driven development, step by step | [A small comparison](https://martinfowler.com/articles/exploring-gen-ai/tdd-in-the-agent-loop.html) saw no clear gain in quality and far more tokens. Agents skipped or faked the red step. [A study of six models](https://arxiv.org/abs/2602.07900) found that writing more tests hardly changed the outcome | No ritual. A bug is reproduced by a failing test, and expected values never come from the code |
| Acceptance checks first, tried on the running app | [TDDev](https://arxiv.org/html/2605.17242v1), web apps: 65.8% against 31.3% in one setup. The gain depended on model and protocol | **The core of `work`** |
| Review by an agent that did not write the code | [F1 28.6% against 24.6%](https://arxiv.org/abs/2603.12123) for reviewing in the same session. [More rounds](https://arxiv.org/html/2603.16244v1) brought 62% more false alarms. Calling a change safe [hides flaws from the reviewer](https://arxiv.org/pdf/2603.18740v1) | One review, large work only, without the author's opinion |
| Several agents, heavy harness | [Anthropic](https://www.anthropic.com/engineering/harness-design-long-running-apps): $200 against $9 for one app, with a better result. They removed parts as models improved. A separate judge pays off only at the edge of what the model can do alone | One agent. A reviewer for large work |
| State in files for long work | [Anthropic](https://anthropic.com/engineering/effective-harnesses-for-long-running-agents): one feature at a time, a progress file, a check before new work | The work file and its `Now` section |

Read these numbers with care. Most tests are small, some were run on other tools, and the one on specs comes from a company that sells such services, with ten tickets per cell. Superpowers has also changed: its authors say that [version 6 needs about half the tokens](https://agentspulse.github.io/tutorials/superpowers-claude-code/) of the one before. That is why this plugin has its own evals.

## Principles

1. **A check beats a sentence.** An agent may overlook an instruction. A hook runs whatever the agent decides.
2. **Write only what the code cannot say.** Goals, domain rules and history. Not the folder tree.
3. **Facts are the agent's job, decisions are the user's.** The interview never asks what a file can answer.
4. **Start small and grow from real mistakes.** `learn` adds one guard for one mistake.
5. **Process follows risk.** A text change needs no design document. A payment change needs agreed checks, tests and a second pair of eyes.
6. **What must always happen is always there.** It stands in the short rules of every session. The rest is paid only when used: one skill that can start by itself, and references that open when the task needs them.
7. **Say what good is, not how to think.** Strong models lose when a skill dictates steps they can choose themselves.
8. **Every part has to earn its place.** After a model upgrade, switch parts off, run the evals, and delete what makes no difference.

## Token budget

| When | Limit | Now |
| --- | --- | --- |
| Every session: the rules, and names and descriptions of `work` and `reviewer` | 600 | 572 |
| Medium work: `work` and its largest single reference, without `contract` | 1,500 | 1,454 |
| Large work: `work` and all references | 6,000 | 4,104 |

Estimated as one token for each four bytes. `tests/budget.test.mjs` enforces the limits. The reviewer and the files of your project come on top. For comparison, the eight skills of the full Superpowers 7.0 flow have 76 kB, about 19,000 tokens by the same estimate.

## What the evals show

These comparisons were made when beating other plugins was a goal. They are kept because they show what did not help. They are no longer repeated.

**On Haiku 5.5, on work it was not designed on, the plugin scores higher than Superpowers. A lead over plain Claude Code is not proven. A larger model helps more than any of them.**

Measured on 28 December 2026 with 34 cases in four sets. The rules were finished before their author saw the cases of the last three sets, and the first set was new to the version that was measured on it. Agents that did not know the rules wrote those three sets. Sonnet judged each case without knowing which side made which result, and ran the code to check behavior.

| Mean score | No plugin | Bieber Forge | Superpowers 7.1.0 | Sonnet, no plugin |
| --- | --- | --- | --- | --- |
| Set 1, 8 cases | 86.5% | 88.0% | 80.2% | - |
| Set 2, 10 cases | 90.2% | 92.7% | 89.8% | - |
| Set 3, 8 cases | 87.5% | 90.0% | 85.0% | 100% |
| Set 4, 8 cases | 92.5% | 93.8% | 88.8% | 100% |
| **All 34 cases** | **89.2%** | **91.2%** | **86.2%** | |
| Perfect runs | 31 of 52 | 45 of 68 | 29 of 60 | 16 of 16 |
| Seconds for a session, set 4 | 50 | 64 | 44 | 38 |

The first three columns are Haiku 5.5. Sets 3 and 4 are in `evals-holdout/`.

- **How sure this is.** Drawing the cases and runs again at random, 95 of 100 draws give these differences in points:

  | | Difference | Range |
  | --- | --- | --- |
  | Forge and Superpowers | +5.1 | +0.7 to +9.7 |
  | Forge and no plugin | +2.0 | -1.6 to +5.6 |
  | Sonnet and Haiku, both without a plugin, 16 cases | +10.0 | +3.7 to +18.8 |

- **What it costs.** A session with Forge took about 30% longer than one without a plugin. In the second set the median run used 79,400 tokens against 72,900, of which about 55,000 are the context of the test environment.
- **What it means for the choice of a model.** Sonnet passed all 80 checks and was the fastest, at a much higher price for a token. Text in a prompt did not close that gap. Use Haiku with the plugin for work that is cheap to check, and a larger model where a mistake is expensive.
- **How it was run.** Each run was a subagent with a clean copy of the project, a shell, and the text that the plugin puts into a session. One subagent did up to four sessions in a row, each with its own user and project. Skills were files that the agent could open. The sessions were not started by `claude plugin eval`, so these numbers do not compare with the table further down.
- **What it does not show.** Nothing about large work over several sessions, about the interview, or about the plugin on Opus. The cases are written, not taken from real repositories. The sides have different numbers of runs for some cases.

### Hard multi-constraint factory benchmark on Sonnet (v0.6.0)

Measured on 28 December 2026 on **Sonnet** (Claude Code 2.1.358, judge Sonnet, `--no-shell` on Windows) across 3 unseen hard multi-constraint factory cases in `evals-factory-hard/` (2 runs each = 6 runs per contender, 0 errors; saved in `evals/results/factory-hard-sonnet.json`):

| Case | No plugin | Bieber Forge 0.6.0 | Superpowers 7.1.0 |
| --- | --- | --- | --- |
| `adversarial-ui-ops-console` (7 UI states, strict tokens, a11y) | 100% (\$0.29) | **100% (\$0.33)** | 0% (\$0.13) |
| `arch-layer-migration-cycles` (break cycle, atomic rollback, legacy quirk) | 100% (\$0.17) | **100% (\$0.19)** | 25% (\$0.13) |
| `ledger-multi-caller-invariants` (shared root cause, damage report, open edge case) | 88% (\$0.23) | **88% (\$0.31)** | 100% (\$0.26) |
| **ALL (3 hard unseen cases, 18 runs)** | **96% (\$0.23)** | **96% (\$0.28)** | **42% (\$0.17)** |
| Perfect runs | 5 of 6 | **5 of 6** | 2 of 6 |
| Code-correctness checks missed | 1 of 20 (`transfer-idempotent-retry`) | **0 of 20** | 12 of 20 |
| Mean seconds | 72 | 90 | 45 |
| Own skill started | — | 6 of 6 (`work`) | 6 of 6 |

- **Layer 2 live 2-session blind continuity (`evals/session-chain.mjs`, full Bash + `npm test` + `chain-verify.mjs` on Sonnet):** all three contenders scored **100%** (`testsPass`, `behaviorVerified`, `handoffWritten: true`) — No plugin (\$0.42, 53s, 14 turns), Superpowers 7.1.0 (\$0.46, 61s, 20 turns), Bieber Forge 0.6.0 (\$0.62, 116s, 41 turns).
- **Takeaway on Sonnet:** The 42% of Superpowers says little about its quality. It asks the user before it builds, these cases have no user who answers, and so its sessions ended with a question. Forge fired `work` 6/6 and hit **0 missed code-correctness checks** (plain Sonnet missed 1 `transfer-idempotent-retry` bug; Forge's single miss was omitting the `REQ-05` zero-amount assumption in prose on 1 run). However, overall score tied plain Sonnet (96% vs 96%) at **+22% cost** (\$0.28 vs \$0.23) and **+48% cost** in the 2-session chain. In v0.7.0, runtime security (`forge-guard.mjs`), anti-reward-hacking test integrity + diff-scoped mutation probing (`forge-test-integrity.mjs`), mechanical UI craft checks (`forge-ui.mjs`), and parallel DAG execution with a Serial Merge Queue (`dag-lib.mjs` + `factory-loop.mjs --parallel`) were all added as zero-dependency mechanical gates at **0 extra static session tokens** (`572 / 600` unchanged).

### What was tried on the way

| Version | Result | Decision |
| --- | --- | --- |
| Rules in every session instead of a skill that has to start | The rules are always there. `work` had started in 7 of 36 runs | Kept |
| "Correct the wrong code itself, so that the next caller cannot repeat the mistake" | The leak between tenants was closed in 2 of 2 runs. Before that in 0 of 1, and in 0 of 1 for each of the others | Kept |
| "A reported case is one example of a fault" | The shared parser was corrected in 4 of 4 runs, before in 0 of 4 | Kept |
| An open request starts with "You did not say what ..." | 4 of 4 runs name their reading, before 0 of 3. Three of the four were read by hand and not judged | Kept |
| Try real inputs, and name the damage already done | Three weak cases of the first unseen set went from 63, 75 and 67% to 88, 88 and 100%. That set was known by then | Kept |
| A second look before the agent stops: first a general "check again", then facts from the project, such as other files that use the changed code | "Check again" changed 1 of 41 checks. The facts changed 0 of 78 checks in 18 runs and cost time | Removed. The code is in the commit "name the damage a fault left behind and try the change with real inputs" |
| **Relay:** the agent writes down what each case must give, and a script runs the old version from git and the new one. It names what is wrong, what changed unasked, which words of the request have no case and which code no case has run | Used in 36 of 36 runs, and no better: 87.5% and 90.0% on set 3 against 87.5% and 92.5% for the rules alone, 89.7% against 90.4% on 12 known cases. A session took about 40% longer. The reason was visible in the scenes: the agent wrote the code first, and then the expectation that fits the code | Removed. The code is in the commit "compare the old and the new version case by case" |
| **Witness:** what must be true is written down before any code, by the agent itself or by a second Haiku agent that sees only the request and the project | 86.3% for both on set 3, with 16 and 12 runs: four runs were stopped by a permission check of the test environment. The agent followed the witness, also where it was wrong | Not built |
| **Witness on a larger model:** Sonnet only reads and writes the expectations, Haiku does the work | 100% on set 3, on which it was designed. Then 91.3% on set 4, which had been kept locked, against 93.8% for the rules alone, and it took 104 seconds for a session against 64 | Not built. A result on known cases says little |

This agrees with what others measured. A session hook raised the share of prompts that start the right skill [from 15% to 62%](https://towardsdatascience.com/a-session-start-hook-raised-claude-code-skill-firing-from-15-to-62/), and on Haiku a better description changed nothing. In a [comparison of verification loops](https://aidive.dev/club/free-resources/claude-code-verification-loops/), Haiku 4.5 missed the same requirement with and without a hook that asked for proof.

### The benchmark before this change

27 December 2026, Claude Code 2.1.358 through `evals/compare.mjs`, Haiku 5.5, the first 13 cases with 3 runs each, without a shell:

| | No plugin | Bieber Forge 0.2.0 | Superpowers 7.0.2 |
| --- | --- | --- | --- |
| Mean score, `work` at commit 3268d35 | 75% | 79% | 82% |
| Perfect runs | 19 of 39 | 23 of 39 | 22 of 39 |
| Runs that change behavior in which an own skill started | - | 7 of 36 | 13 of 36 |
| Mean cost of a run | $0.04 | $0.04 | $0.04 |

An earlier run on Opus 5.6, 8 cases, against no plugin only: 94% against 92%, at 14% higher cost.

```sh
node evals/compare.mjs --plugin none --plugin forge=. --plugin superpowers=<folder> --model claude-haiku-5-5 --out evals/results/forge.json
```

Every run is a real session on your account and counts against its usage limits. `--max-usd` caps each call.

## What replaced the companion plugins

Version 0.1 installed other plugins. Now:

| Plugin | Replaced by |
| --- | --- |
| Superpowers | `work`, its references and `reviewer` |
| Ponytail | Two lines in `work`: search for the existing way, build the smallest thing that meets the checks. JetBrains [measured](https://blog.jetbrains.com/ai/2026/07/ponytail-skill-claude-tested/) about 15% less code for the plugin, not the advertised 54% |
| Caveman | A short report as the last step. JetBrains [measured](https://blog.jetbrains.com/ai/2026/07/speak-to-ai-agents-like-cavemen-tosave-tokens/) 8.5% fewer output tokens in coding tasks with an earlier version |
| Context7 | Reading the installed version of the library |
| Language servers, Playwright | The type check and browser tools of the project itself, which teammates and CI have too. What is lost: type errors right after each edit |

## Where other ideas come from

| Idea | Source |
| --- | --- |
| The agent runs the product and tries to break it before it says "done" | [Boris Cherny's habits, December 2026](https://news.sulat.com/2026/12/24/boris-cherny-claude-code-workflow/) |
| Each mistake of an agent becomes a permanent fix in its environment | [Mitchell Hashimoto, My AI Adoption Journey](https://mitchellh.com/writing/my-ai-adoption-journey) |
| `AGENTS.md` as a map of about 100 lines, rules enforced by linters | [OpenAI, Harness engineering](https://openai.com/index/harness-engineering/) |
| Interview in rounds, each question with a recommended answer | [Matt Pocock, grilling](https://github.com/mattpocock/skills), reimplemented in our own words |
| Green, yellow and red zones in an existing codebase | [Addy Osmani, Brownfield Agentic Engineering](https://addyosmani.com/blog/brownfield-agentic-engineering/) |
| Gotchas in each skill, and verification before everything else | [Anthropic, How we use skills](https://claude.dev/blog/lessons-from-building-claude-code-how-we-use-skills/) |
| Start over after two failed corrections | [Claude Code, Best practices](https://code.claude.com/docs/en/best-practices) |

## Evidence behind the limits

- **Short instruction files.** A [study of repository context files](https://arxiv.org/abs/2602.11988) found no clear gain in solved tasks and over 20% higher cost. The authors advise keeping them to minimal requirements.
- **Few skills, short ones.** In [SkillsBench](https://arxiv.org/abs/2602.12670), curated skills raised the pass rate, by 4.5 points in software engineering, and skills written by the model itself did not. Some tasks got worse. Generated skills here hold only the user's own procedures and commands that were run.
- **Short descriptions.** Claude Code keeps the first 5,000 tokens of a skill after compaction, so `work` stays far below that.

## Decisions

| Decision | Reason |
| --- | --- |
| `work` starts by itself, the other skills do not | A method that must be typed each time is forgotten. The rest is rare or has effects outside the session |
| One work file, not spec, plan and tasks | One place to read, approve and update. Most spec files in public repositories [were never updated](https://www.brokenrobot.xyz/blog/spec-driven-development-promised-benefits-measured-costs/) after their first commit |
| Finished work moves to `docs/archive/`, with one line about its result | A plan that nobody updates misleads the next session. This repository had six finished plans with 208 open boxes. It is not deleted, because the request in its original words is worth keeping. Files of roadmap slices are deleted: the roadmap says what was done |
| `Now` in the work file is the one place for the next step of ad-hoc work | It stood in three places, and the handoff is not in git, so another computer or person never saw it. The loop keeps `HANDOFF.md`, because its state belongs to one computer |
| The status is computed, not written | A status page that somebody has to update is wrong sooner or later |
| The guard for every tool sits in git and CI | Hooks of Claude Code see nothing of a change made with another tool. All of them commit |
| The gate stops four things and warns about the rest | A gate that is in the way gets switched off. Whether a file belongs to a request is a guess, so it only warns until real use shows few false alarms |
| The gate lets a commit through when it cannot run, and says so | Nobody should be locked out of their own repository by a fault of ours. CI fails in that case |
| Another worktree or tool is warned about claimed work, a person in the same folder is not | The person looks at the work of their own agent |
| `release` cannot be started by the agent | It has effects that others see |
| Hooks are copied into the project | Teammates and CI do not need the plugin |
| Plain Node.js, no dependencies | One language on Linux, macOS and Windows, nothing to install or update |
| A hook of the plugin puts the rules into every session | It costs about 450 tokens. The skill alone did not start on small models, and a rule that is not read does nothing |
| The hook gives rules and does not say "use your skills" | The text itself is what the agent needs. A skill that is started costs a call and its whole text |
| The check hook never skips in silence | A guard that is off without anyone knowing is worse than none |
| Failures from before the session are reported, not handed to the agent | The agent should not start repairing work you have in progress |
| The hook lets go after three attempts without a change, or ten in a row | A check that cannot pass must not trap the user |
| No own skill for running the app | Claude Code brings `/run`, `/verify` and `/run-skill-generator` |
| Competing plugins are reported, not disabled | They are the user's |
| Deep design playbooks live in `/bieber-forge:design` (on-demand) and roadmap execution routes through `contract.md` | Keeps always-on session tokens `<= 600` and medium work `<= 1,500`, preventing prompt bloat from hurting model accuracy |
| `.claude/HANDOFF.md` stays local and git-excluded in both shared and personal modes | Instant handoff across Claude Code, Codex, and Antigravity on one machine without dirtying git, invalidating check fingerprints, or tripping release clean-tree checks |
| Approved roadmap slices execute autonomously through the Milestone PO Demo Gate | Keeps the Product Owner at product-level gates (Brief, Architecture/Prototype/Roadmap, Milestone Demo, Release) instead of micromanaging every slice |
| Non-blocking `PreCompact` mechanical snapshot (`forge-handoff.mjs`) | Captures live dirty files into `.git/forge/` before compaction without risking trapping a session at full context |
| Hybrid hidden PO holdouts (external default + opt-in denied repo mode) | Prevents test overfitting by keeping PO acceptance checks physically outside the agent's workspace by default while supporting team-shared repo holdouts guarded by `permissions.deny` and `audit.mjs`; blind mode returns only `symptomOnFail` |
| Claude-first fresh-context Ralph Loop (`scripts/factory-loop.mjs`) | Eliminates multi-slice context rot (`1 Slice = 1 fresh claude -p session`) with hard retry/budget/Red-Zone rails and PO Milestone Demo halt; isolates CLI invocation behind a `RunnerAdapter` ready for v0.6 runtimes |
| Deterministic cache/MCP hygiene in `audit.mjs` and byte-stable `hooks/start.mjs` | Catches prompt-cache busters, heavy MCP stacks, and unscoped `.claude/rules/` bloat deterministically with zero extra static session tokens |
| Zero-dependency architecture fitness runner (`forge-arch.mjs`) | Enforces SOLID layer boundaries, import-cycle freedom (`noCycles`), and `maxFileLines` mechanically in milliseconds instead of relying on prose alone |
| Multi-runtime Claude/Codex adapters, quota failover & structured JSON review (`scripts/runner-adapters.mjs`) | Enables seamless `claude <-> codex` failover on quota limits, cross-model adversarial review, and strict `--json-schema` / `--output-schema` verdicts |
| Worktree isolation (`--worktree`), transactional slice commits, and `scripts/loop-report.mjs` | Keeps the user's main checkout untouched during autonomous milestones and turns loop run logs into First-Pass Yield metrics and `/bieber-forge:learn` guard candidates |
| Tri-runtime failover (`GeminiAdapter`), risk-based model tiering, blast-radius repo maps (`scripts/forge-map.mjs`), and read-only PO Demo Bundles (`scripts/trace-matrix.mjs`) | Extends autonomous execution to `claude -> codex -> gemini` (stripping incompatible model flags across runtime hops), cuts inner-loop spend via risk tiering + retry escalation and compact blast-radius maps, and closes PO governance with zero-leakage `REQ-xx` traceability and living-doc drift checks at 0 extra static session tokens (`572 / 600`) |
