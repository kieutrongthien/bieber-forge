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
