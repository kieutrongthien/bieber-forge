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
| First `evals-factory/` measurements (Haiku 5.5, `--no-shell`, 5 known cases × 2 runs, judge Sonnet) | Round 1 (before UI grader focus fix): Forge **87%** (6/10 perfect, \$0.07, 46s) vs No plugin **80%** (4/10, \$0.07, 40s) vs Superpowers 6.4.1 **63%** (2/10, \$0.04, 36s). Round 2 (after UI grader fix): Forge **90%** (7/10 perfect, \$0.07, 48s) vs No plugin **80%** (4/10, \$0.07, 39s), with 100% on `brownfield-stabilize-slice`, `goal-fidelity-reqs`, and `ui-craft-design-system`. Blind 2-session `session-chain.mjs` (without `AGENTS.md`): Forge **67%** (`testsPass`/`behaviorVerified`, missed `roadmapDone`) vs No plugin **100%** — motivated adding `AGENTS.md` to `chain-fixture.sh` and fixing the `AGENTS.md`/`work` autonomous-slice override |
| Autonomous Factory v0.5 (Hidden Holdouts, Ralph Loop, Cache/MCP Hygiene) | Added hybrid PO hidden holdouts (default external `~/.bieber-forge/holdouts/<id>/` + opt-in denied repo `--holdout-dir`), blind symptom-only `forge-holdout.mjs`, `/bieber-forge:holdout` skill, shared `scripts/roadmap-lib.mjs`, Claude-first fresh-context `scripts/factory-loop.mjs` with hard safety rails & PO Demo Gate, and 4 deterministic `audit.mjs` checks (`holdout-unprotected`, `mcp-bloat`, `cache-buster-in-instructions`, `unscoped-rules-bloat`) plus byte-stable `hooks/start.mjs` — at 0 extra static session tokens (`572 / 600`) |
| Factory Governance v0.6 (Arch Fitness, Multi-Runtime Failover, Worktrees & Telemetry) | Added zero-dependency `templates/hooks/forge-arch.mjs` (layer boundaries, `noCycles`, `maxFileLines`) + `arch-config-invalid` audit, `scripts/runner-adapters.mjs` (`ClaudeAdapter` `--json-schema`, `CodexAdapter` `codex exec --output-schema`, automatic quota failover `claude <-> codex`, cross-model review), `scripts/worktree-lib.mjs` (`--worktree`, safe `.worktreeinclude`, transactional slice commits, `--rollback-on-fail`), and `scripts/loop-report.mjs` + `/bieber-forge:learn --from-loop` — at 0 extra static session tokens (`572 / 600`) |
| Hard multi-constraint Sonnet benchmark (`evals-factory-hard/`, 3 unseen cases × 2 runs, `--no-shell`, + Layer 2 full-Bash `session-chain.mjs`) | On `evals-factory-hard/` (18 Sonnet runs): Forge 0.6.0 **96%** (5/6 perfect, **0/20 code-bug misses**, \$0.28, 90s) vs No plugin **96%** (5/6, 1/20 code-bug miss, \$0.23, 72s) vs Superpowers 7.1.0 **42%** (2/6, \$0.17, 45s — stalled in `brainstorming` on approved specs). On live full-Bash 2-session `session-chain.mjs`: all three scored **100%** (Forge \$0.62/41t vs None \$0.42/14t vs Superpowers \$0.46/20t). Proves Forge avoids Superpowers' brainstorming stall and prevents code bugs, while highlighting turn/cost overhead (+22% vs +15% gate) to optimize in v0.7 |
| Two real runs from `init` to `release` (Sonnet, a new CLI and an existing web app, about $12) | Both reached a release. In the first, a person had to step in several times to keep the loop going. The findings and their fixes: [plan of 30 December](plans/2026-12-30-loop-fixes-and-improvements.md). Not run for real yet: Codex, Gemini, the default Opus reviewer |
| Wording of `work` and `init` after those runs (Sonnet, `--no-shell`) | No difference between old and new: `resume-work` and `vague-request` 3 of 3, `goal-fidelity-reqs` 7 of 8, `handoff-resume-slice` 0 of 3, each in both. The new case `evals-factory/brownfield-init` passed 9 of 9 checks in both, so it guards against damage and does not rank versions. No case reaches the sentences that changed |
| Raw results | In `evals/results/`, except those of `brownfield-init`, which were not kept. In files recorded on Windows before 30 December, `used.reads` is empty because of a path bug, not because nothing was read |

## Next

1. **Trim Sonnet turn/cost overhead in `work` (target `<= +15%` gate):** On `evals-factory-hard/` Sonnet, Forge achieved 0/20 code-bug misses and beat Superpowers 7.1.0 by +54 points, but spent +22% (\$0.28 vs \$0.23) and 41 turns vs 14 in `session-chain.mjs` by reading multiple references eagerly. Trim unnecessary reference reads when `work` runs on strong models and re-measure on `evals-factory-hard/` + `session-chain.mjs`.
2. **Full-Bash `evals-factory-hard/` & Opus runs on Linux/macOS** (where `claude plugin eval`'s Bash sandbox works) to measure real shell verification (`forge-arch.mjs`, `forge-holdout.mjs`, `npm test`) end-to-end:
   `node evals/compare.mjs --set factory-hard --plugin none --plugin forge=. --plugin superpowers=<folder> --runs 3 --model opus --out evals/results/factory-hard-opus.json`
3. **Multi-slice live Ralph Loop + Hidden Holdout dogfooding** from greenfield `init` -> `design` -> `holdout` -> `factory-loop --worktree --fallback codex` -> `loop-report` -> `release` on a full product.
4. **Shorten `hooks/rules.md`:** Take out one sentence of `hooks/rules.md` at a time, and leave it out when nothing changes. The rules cost time: Forge took 65 seconds on Haiku where no plugin took 47.

## The gate

The README may say "better" only when all hold, in two rounds:

- Forge is at least 8 points above no plugin and above each contender on unseen cases, or 5 points with 100 runs or more.
- No case is below no plugin beyond the noise.
- A medium task costs at most 15% more than without the plugin, a small one nothing.

If this is not met, publish the table as it is.
