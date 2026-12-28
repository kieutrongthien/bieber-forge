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
| Veteran Software Factory v0.4 architecture | Added `/bieber-forge:design` (SOLID/DRY/patterns, anti-AI-slop UI + HTML prototype, `REQ-xx` roadmap), `/bieber-forge:handoff` + `PreCompact` snapshot + `SessionStart` digest for Claude Code/Codex/Antigravity continuity, `craft.md`, rebuilt `interface.md`, autonomous Milestone slice loop + PO Demo Gate, 5-dimension `reviewer`, Production Readiness Gate in `release`, 5 factory hygiene checks in `audit.mjs`, and two-layer `evals-factory/` suite |
| First `evals-factory/` measurement (Haiku 5.5, `--no-shell`, 5 known cases × 2 runs, judge Sonnet) | Forge **87%** (6/10 perfect, \$0.07, 46s, 9/10 own skill) vs No plugin **80%** (4/10, \$0.07, 40s) vs Superpowers 6.4.1 **63%** (2/10, \$0.04, 36s). Biggest lead on `brownfield-stabilize-slice` (100% vs 67% vs 67%), `architecture-solid-strategy` (100% vs 100% vs 50%), and `ui-craft-design-system` (67% vs 67% vs 33%). Live 2-session `session-chain.mjs` passed 100% on both `none` and `forge` before removing the handoff filename hint from `session1.md` |

## Next

1. **Run unseen factory holdout cases & full-Bash `evals-factory/`** on Linux/macOS (where `claude plugin eval`'s Bash sandbox works) and on **Sonnet / Opus**, after user approval:
   `node evals/compare.mjs --set factory --plugin none --plugin forge=. --plugin superpowers=<folder> --runs 3 --model claude-sonnet-4-6 --out evals/results/factory.json`
   `node evals/compare.mjs --set holdout --plugin none --plugin forge=. --plugin superpowers=<folder> --runs 5 --model claude-haiku-5-5 --out evals/results/holdout.json`
2. **Two-session blind continuity runs** with the hardened `evals/session-chain.mjs` (no handoff filename hint in `session1.md`; scores `testsPass`, `behaviorVerified`, and `roadmapDone` neutrally across all contenders).
3. **Larger models.** Check that v0.4 factory rules and `contract.md` improve Sonnet and Opus on multi-requirement / continuity / architecture work without lowering single-task solve rate.
4. **Shorten.** Take out one sentence of `hooks/rules.md` at a time, and leave it out when nothing changes. The rules cost time: Forge took 65 seconds where no plugin took 47.
5. **Real-world dogfooding** from greenfield `init` -> `design` -> `work` -> `handoff` (Claude Code ↔ Codex ↔ Antigravity) -> `release` on a full product.

## The gate

The README may say "better" only when all hold, in two rounds:

- Forge is at least 8 points above no plugin and above each contender on unseen cases, or 5 points with 100 runs or more.
- No case is below no plugin beyond the noise.
- A medium task costs at most 15% more than without the plugin, a small one nothing.

If this is not met, publish the table as it is.
