# Design

## Principles

1. **A check beats a sentence.** An agent may overlook an instruction. A hook runs whatever the agent decides.
2. **Write only what the code cannot say.** Goals, domain rules and history. Not the folder tree.
3. **Facts are the agent's job, decisions are the user's.** The interview never asks what a file can answer.
4. **Start small and grow from real mistakes.** `learn` adds one guard for one mistake.
5. **Process follows risk.** A text change needs no design document. A payment change needs a spec, tests and a second pair of eyes.
6. **Pay only when used.** All commands are started by the user, so they cost almost nothing in other sessions.

## Where the ideas come from

| Idea | Source |
| --- | --- |
| The agent runs the product and tries to break it before it says "done" | [Boris Cherny's habits, December 2026](https://news.sulat.com/2026/12/24/boris-cherny-claude-code-workflow/) |
| Each mistake of an agent becomes a permanent fix in its environment | [Mitchell Hashimoto, My AI Adoption Journey](https://mitchellh.com/writing/my-ai-adoption-journey) |
| `AGENTS.md` as a map of about 100 lines, rules enforced by linters | [OpenAI, Harness engineering](https://openai.com/index/harness-engineering/) |
| Interview in rounds, each question with a recommended answer | [Matt Pocock, grilling](https://github.com/mattpocock/skills), reimplemented in our own words |
| Green, yellow and red zones in an existing codebase | [Addy Osmani, Brownfield Agentic Engineering](https://addyosmani.com/blog/brownfield-agentic-engineering/) |
| Gotchas in each skill, and verification before everything else | [Anthropic, How we use skills](https://claude.dev/blog/lessons-from-building-claude-code-how-we-use-skills/) |

## Evidence behind the limits

- **Short instruction files.** A [study of repository context files](https://arxiv.org/abs/2602.11988) found no clear gain in solved tasks and over 20% higher cost. The authors advise keeping them to minimal requirements.
- **Few generated skills.** In [SkillsBench](https://arxiv.org/abs/2602.12670), curated skills raised the pass rate and skills written by the model itself did not. Generated skills here hold only the user's own procedures and commands that were run.
- **Full process only for large tasks.** In a [test of 42 issues in Codex](https://www.randalolson.com/2026/12/12/superpowers-plugin-coding-agent/), Superpowers lowered the solve rate of two stronger models, raised that of a smaller one, and cost more in all three. One test in one tool does not settle it, so the plugin limits the process instead of dropping it.
- **Caveman off at the start.** [JetBrains measured](https://blog.jetbrains.com/ai/2026/07/speak-to-ai-agents-like-cavemen-tosave-tokens/) 8.5% fewer output tokens in coding tasks with an earlier version. That is little in return for terser questions during the interview.

## Decisions

| Decision | Reason |
| --- | --- |
| Hooks are copied into the project | Teammates and CI do not need the plugin |
| Plain Node.js, no dependencies | One language on Linux, macOS and Windows, nothing to install or update |
| No session hook in the plugin itself | It would cost context in projects that never use it |
| The check hook never skips in silence | A guard that is off without anyone knowing is worse than none |
| Failures from before the session are reported, not handed to the agent | The agent should not start repairing work you have in progress |
| The hook lets go after three attempts without a change, or ten in a row | A check that cannot pass must not trap the user |
| No own skill for running the app | Claude Code brings `/run`, `/verify` and `/run-skill-generator` |
| Personal taste, such as the mode of Caveman, goes to `settings.local.json` | It must not reach teammates |
