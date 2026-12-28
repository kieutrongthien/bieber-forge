# Improvement Plan

**Goal:** Bieber Forge scores higher than plain Claude Code and than each popular plugin, shown on cases that were not used to design the change.

**Where it stands (28 December 2026):** on Haiku 5.5 ahead of Superpowers by 5 points on 34 unseen cases, more than the noise. Ahead of no plugin by 2 points, less than the noise. The gate below is not met. Numbers: [design.md](design.md#what-the-evals-show).

## Rules for this work

- A change is designed on the cases in `evals/` and judged on cases that its author has not seen. Once their results were read, those cases are known: move them to `evals/` and have new ones written by somebody who does not know the change.
- Every part earns its place with numbers, or it goes.
- A session pays at most 600 tokens before any work.
- No dependency on another plugin.
- Every benchmark stage spends the user's money. Ask before it starts.

## Done

| Task | Result |
| --- | --- |
| A measure that can decide | Overlays and sets in `evals/compare.mjs`, a dev and a holdout set |
| Does the method help when it does not have to start? | Yes on the known cases, by a small margin on unseen ones. The rules are now in every session |
| Show who else uses the code | Built and measured as a second look before the agent stops. It found the right files and changed no result, because the rules had already led the agent there. Removed |
| A method that checks results against expectations | Three versions built or simulated, none better on unseen cases. See [what was tried](design.md#what-was-tried-on-the-way) |
| More unseen cases | 16 new ones, 80 checks. The rules were not changed after them |
| Where the hook lives | In the plugin, so it works in every project at once |

## Next

1. **Repeat the comparison with `claude plugin eval`** on a machine that is signed in and where the sandbox starts. The last one ran in subagents.
   `node evals/compare.mjs --set holdout --plugin none --plugin forge=. --plugin superpowers=<folder> --runs 5 --model claude-haiku-5-5 --out evals/results/holdout.json`
2. **Harder and larger cases.** Sonnet without a plugin passes all 80 checks of the holdout set, and plain Haiku about 90%. These cases cannot show whether a plugin helps a larger model. Needed: work over several parts and sessions, where a plan, a work file and a review could matter.
3. **Larger models.** Superpowers [lowered the solve rate of the strongest model](https://www.randalolson.com/2026/12/12/superpowers-plugin-coding-agent/) in another test. Check that our rules do not do the same on Sonnet and Opus.
4. **Shorten.** Take out one sentence of `hooks/rules.md` at a time, and leave it out when nothing changes. The rules cost time: Forge took 65 seconds where no plugin took 47.
5. **What still goes wrong on Haiku.** A word of the request that is read too narrowly ("takes out of the stock" without changing the stock), a second function with the same fault, two records that disagree, and data that the old version left behind. More text did not help here. A larger model did.
6. **Real cases** from real repositories in place of written ones.

## The gate

The README may say "better" only when all hold, in two rounds:

- Forge is at least 8 points above no plugin and above each contender on unseen cases, or 5 points with 100 runs or more.
- No case is below no plugin beyond the noise.
- A medium task costs at most 15% more than without the plugin, a small one nothing.

If this is not met, publish the table as it is.
