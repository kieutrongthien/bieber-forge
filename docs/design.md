# Design

## Goal

One plugin for the whole life of a software project, without other plugins, that costs little where it is not needed. "Best for every project" cannot be proven, so the goal is stated as something that can be measured, against Claude Code without the plugin:

- not worse on any eval case, beyond the spread between runs
- better on large and vague work
- next to no extra cost on small work

## The method

**Agree on acceptance checks, build in slices, prove by running, and let the risk decide how much of that a task gets.**

| Method we looked at | What the evidence says | What we do |
| --- | --- | --- |
| Full process for every task | In a [test of 42 issues in Codex](https://www.randalolson.com/2026/12/12/superpowers-plugin-coding-agent/), Superpowers lowered the solve rate of the strongest model from 65.5% to 54.8% and raised its median cost from $0.75 to $2.19. The smallest model gained, from 27.4% to 34.5% | Process by size. Small work gets none |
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
| Medium work: `work` and its largest single reference, without `contract` | 1,500 | 1,495 |
| Large work: `work` and all references | 6,000 | 2,836 |

Estimated as one token for each four bytes. `tests/budget.test.mjs` enforces the limits. The reviewer and the files of your project come on top. For comparison, the eight skills of the full Superpowers 7.0 flow have 76 kB, about 19,000 tokens by the same estimate.

## What the evals show

**On work it was not designed on, the plugin no longer scores below Superpowers. It is not proven to be better than Superpowers or than plain Claude Code: the lead is smaller than the noise.**

Measured on 28 December 2026 on Haiku 5.5 with two sets of cases that nobody had seen while the rules were written. An agent that did not know the rules wrote the second set, with 47 checks in JavaScript and Python. Sonnet judged each case without knowing which plugin made which result, and ran the code to check behavior.

| | No plugin | Bieber Forge | Superpowers 7.1.0 |
| --- | --- | --- | --- |
| First unseen set, 8 cases, 2 runs each | 86.5% | 88.0% | 80.2% |
| Second unseen set, 10 cases, 2 runs each, final rules | 90.2% | 92.7% | 89.8% |
| Perfect runs, both sets | 21 of 36 | 23 of 36 | 18 of 36 |
| Median tokens of a run, second set | 72,900 | 79,400 | 76,100 |
| Median time of a run, second set | 47 s | 65 s | 53 s |

- **How sure this is.** Drawing the cases and runs of both sets again at random, the difference to Superpowers lies between -2 and +13 points in 95 of 100 draws, and the difference to no plugin between -3 and +7.
- **About 55,000 of the tokens are the same for all:** the context of the test environment. The rest is work, and there Forge needs more than the others. Its time and tokens still include the second look, which was removed afterwards.
- **How it was run.** Each run was a fresh subagent with a clean copy of the project, a shell, and the text that the plugin puts into a session. Skills were files that the agent could open. The sessions were not started by `claude plugin eval`, so these numbers do not compare with the table below. In a first round on known cases, the agents could also see a message about this benchmark. Later rounds told them to ignore it.

### What was tried on the way

| Version | Result | Decision |
| --- | --- | --- |
| Rules in every session instead of a skill that has to start | The rules are always there. `work` had started in 7 of 36 runs | Kept |
| "Correct the wrong code itself, so that the next caller cannot repeat the mistake" | The leak between tenants was closed in 2 of 2 runs. Before that in 0 of 1, and in 0 of 1 for each of the others | Kept |
| "A reported case is one example of a fault" | The shared parser was corrected in 4 of 4 runs, before in 0 of 4 | Kept |
| An open request starts with "You did not say what ..." | 4 of 4 runs name their reading, before 0 of 3. Three of the four were read by hand and not judged | Kept |
| Try real inputs, and name the damage already done | Three weak cases of the first unseen set went from 63, 75 and 67% to 88, 88 and 100%. That set was known by then | Kept |
| A second look before the agent stops: first a general "check again", then facts from the project, such as other files that use the changed code | "Check again" changed 1 of 41 checks. The facts changed 0 of 78 checks in 18 runs and cost time | Removed. The code is in the commit "name the damage a fault left behind and try the change with real inputs" |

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
| The work file is deleted in the end | A plan that nobody updates misleads the next session. Lasting decisions go to the brief |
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
