// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Grounded telemetry reporter for .git/forge/loop-runs/*.json.
// Computes First-Pass Yield, cost/latency per slice, gate failure breakdown, quota failovers,
// and recurring failure candidates for /bieber-forge:learn. Zero dependencies.
//
//   node scripts/loop-report.mjs --dir <project> [--all] [--json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { git, main, print } from "./lib.mjs";

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };

function resolveLogDir(dir) {
  const root = path.resolve(dir || ".");
  const common = git(root, "rev-parse", "--git-common-dir");
  if (!common) return null;
  const candidate = path.resolve(root, common, "forge", "loop-runs");
  if (fs.existsSync(candidate)) return candidate;
  const gitDir = git(root, "rev-parse", "--git-dir");
  return gitDir ? path.resolve(root, gitDir, "forge", "loop-runs") : null;
}

function normalizeArchPattern(line) {
  const rule = line.match(/^\[([^\]]+)\]/)?.[1] ?? "arch";
  return rule;
}

function normalizeHoldoutPattern(line) {
  return line.replace(/\s+/g, " ").trim().slice(0, 120);
}

export function analyzeLoopRuns(dir, { all = false, extraRuns = [] } = {}) {
  const logDir = resolveLogDir(dir);
  const empty = {
    runsAnalyzed: 0,
    corruptedLogs: 0,
    slicesAttempted: 0,
    slicesFirstPass: 0,
    firstPassYield: 0,
    totalUsd: 0,
    meanUsdPerSlice: 0,
    totalTokens: 0,
    totalSeconds: 0,
    failovers: 0,
    escalations: 0,
    byModel: {},
    gateFailures: { check: 0, tamper: 0, testIntegrity: 0, arch: 0, ui: 0, holdout: 0, reviewer: 0, lease: 0, postMerge: 0, error: 0, blocked: 0 },
    recurringGuards: [],
  };
  const files = (logDir && fs.existsSync(logDir))
    ? fs.readdirSync(logDir).filter((f) => f.endsWith(".json")).sort()
    : [];
  const inMemory = Array.isArray(extraRuns) ? extraRuns.filter((d) => d && typeof d === "object" && Array.isArray(d.runs)) : [];
  if (!files.length && !inMemory.length) return empty;
  const targets = all ? files : (inMemory.length ? [] : [files[files.length - 1]]);

  let runsAnalyzed = 0;
  let corruptedLogs = 0;
  let totalUsd = 0;
  let totalTokens = 0;
  let totalSeconds = 0;
  let failovers = 0;
  let escalations = 0;
  const byModel = {};
  const gateFailures = { check: 0, tamper: 0, testIntegrity: 0, arch: 0, ui: 0, holdout: 0, reviewer: 0, lease: 0, postMerge: 0, error: 0, blocked: 0 };
  const sliceMap = new Map(); // key: runIdx::milestone::slice -> { attempts, passedFirst }
  const symptomCounts = new Map(); // key: source::pattern -> { source, pattern, count }

  const bumpSymptom = (source, pattern) => {
    const key = `${source}::${pattern}`;
    const prev = symptomCounts.get(key) ?? { source, pattern, count: 0 };
    prev.count++;
    symptomCounts.set(key, prev);
  };

  const memTargets = all ? inMemory : inMemory.slice(-1);
  const sources = [
    ...targets.map((name) => ({ kind: "file", name })),
    ...memTargets.map((data) => ({ kind: "memory", data })),
  ];

  for (const [idx, src] of sources.entries()) {
    let data;
    if (src.kind === "memory") {
      data = src.data;
    } else {
      try {
        data = JSON.parse(fs.readFileSync(path.join(logDir, src.name), "utf8"));
        if (!data || typeof data !== "object" || !Array.isArray(data.runs)) throw new Error("not a loop run log");
      } catch {
        corruptedLogs++;
        continue;
      }
    }
    runsAnalyzed++;
    if (data.outcome === "blocked") gateFailures.blocked++;
    const logSpent = Number.isFinite(data.spent) ? data.spent : 0;
    let attemptUsdSum = 0;

    for (const [rIdx, r] of data.runs.entries()) {
      if (!r || typeof r !== "object") continue;
      const runUsd = Number.isFinite(r.usd) ? r.usd : 0;
      attemptUsdSum += runUsd;
      totalTokens += (Number(r.tokens?.input) || 0) + (Number(r.tokens?.output) || 0)
        + (Number(r.reviewTokens?.input) || 0) + (Number(r.reviewTokens?.output) || 0);
      totalSeconds += (Number.isFinite(r.seconds) ? r.seconds : 0) + (Number.isFinite(r.reviewSeconds) ? r.reviewSeconds : 0);
      if (r.failoverFrom && r.failoverTo) failovers++;
      if (r.reviewFailoverFrom && r.reviewFailoverTo) failovers++;
      if (r.aborted === true) continue;

      if (r.escalated === true) escalations++;
      if (r.runtime || r.model) {
        const mKey = `${r.runtime || "unknown"}:${r.model || "default"}`;
        const prevM = byModel[mKey] ?? { attempts: 0, usd: 0 };
        byModel[mKey] = { attempts: prevM.attempts + 1, usd: Number((prevM.usd + runUsd).toFixed(4)) };
      }

      const key = `${idx}::${r.milestone ?? ""}::${r.slice ?? ""}`;
      const st = sliceMap.get(key) ?? { attempts: 0, firstAttemptOk: false };
      st.attempts++;

      let failedGate = false;
      if (r.error || r.reviewError) {
        gateFailures.error++;
        failedGate = true;
      }
      if (r.leasePassed === false) {
        gateFailures.lease++;
        failedGate = true;
        bumpSymptom("lease", "path-lease violation");
      }
      if (r.tamperPassed === false) {
        gateFailures.tamper++;
        failedGate = true;
        bumpSymptom("tamper", "harness or check-command tampering");
      }
      if (r.checkPassed === false) {
        gateFailures.check++;
        failedGate = true;
        bumpSymptom("check", "project check failure");
      }
      if (r.testIntegrityPassed === false) {
        gateFailures.testIntegrity++;
        failedGate = true;
        const viols = Array.isArray(r.testIntegrityViolations) ? r.testIntegrityViolations.filter((v) => typeof v === "string" && v.trim()) : [];
        for (const v of (viols.length ? viols : ["[test-integrity] violation"])) bumpSymptom("testIntegrity", normalizeArchPattern(v));
      }
      if (r.archPassed === false) {
        gateFailures.arch++;
        failedGate = true;
        const viols = Array.isArray(r.archViolations) ? r.archViolations.filter((v) => typeof v === "string" && v.trim()) : [];
        for (const v of (viols.length ? viols : ["[arch] violation"])) bumpSymptom("arch", normalizeArchPattern(v));
      }
      if (r.uiPassed === false) {
        gateFailures.ui++;
        failedGate = true;
        const viols = Array.isArray(r.uiViolations) ? r.uiViolations.filter((v) => typeof v === "string" && v.trim()) : [];
        for (const v of (viols.length ? viols : ["[ui] violation"])) bumpSymptom("ui", normalizeArchPattern(v));
      }
      if (r.postMergeFailed === true) {
        gateFailures.postMerge++;
        failedGate = true;
        bumpSymptom("postMerge", "post-merge integration regression");
      }
      if (r.holdoutPassed === false) {
        gateFailures.holdout++;
        failedGate = true;
        const syms = Array.isArray(r.holdoutSymptoms) ? r.holdoutSymptoms.filter((s) => typeof s === "string" && s.trim()) : [];
        for (const s of (syms.length ? syms : ["holdout failure"])) bumpSymptom("holdout", normalizeHoldoutPattern(s));
      }
      if (r.reviewReady === false) {
        gateFailures.reviewer++;
        failedGate = true;
        bumpSymptom("reviewer", "independent reviewer not_ready");
      }
      const isLastInBlockedRun = data.outcome === "blocked" && rIdx === data.runs.length - 1;
      const explicitPass = r.passed === true || (r.passed === undefined && !failedGate && !isLastInBlockedRun);
      if (r.attempt === 1 && !failedGate && explicitPass) st.firstAttemptOk = true;
      sliceMap.set(key, st);
    }

    totalUsd += logSpent > 0 ? logSpent : attemptUsdSum;
  }

  const slicesAttempted = sliceMap.size;
  const slicesFirstPass = [...sliceMap.values()].filter((s) => s.attempts === 1 && s.firstAttemptOk).length;
  const firstPassYield = slicesAttempted ? Math.round((slicesFirstPass / slicesAttempted) * 100) : 0;
  const meanUsdPerSlice = slicesAttempted ? Number((totalUsd / slicesAttempted).toFixed(4)) : 0;

  const suggest = (source, pattern) => {
    if (source === "tamper") return "Review why slices attempted to modify harness files or check scripts and tighten slice scope/instructions.";
    if (source === "arch") return `Strengthen architecture boundary guidance / exemplar in architecture.md or path-scoped .claude/rules/ for recurring [${pattern}] violations.`;
    if (source === "testIntegrity") return `Reinforce testing discipline in AGENTS.md / .claude/rules/ to prevent recurring [${pattern}] test-weakening attempts.`;
    if (source === "ui") return `Clarify design token & a11y examples in design-system.md for recurring [${pattern}] UI violations.`;
    if (source === "lease") return "Refine slice Paths leases in roadmap.md or isolate shared modules into a prerequisite slice.";
    if (source === "postMerge") return "Tighten slice Paths leases or add explicit Depends edges in roadmap.md to prevent cross-slice integration conflicts.";
    if (source === "holdout") return `Add a targeted unit/integration test or domain rule in AGENTS.md preventing: ${pattern}`;
    if (source === "check") return "Inspect recurring check failures and add a fast pre-check or clearer command hint in AGENTS.md.";
    return "Convert recurring independent-review findings into a deterministic check or architecture rule.";
  };

  const recurringGuards = [...symptomCounts.values()]
    .filter((x) => x.count >= 2)
    .sort((a, b) => b.count - a.count)
    .map((x) => ({ ...x, suggestion: suggest(x.source, x.pattern) }));

  return {
    runsAnalyzed,
    corruptedLogs,
    slicesAttempted,
    slicesFirstPass,
    firstPassYield,
    totalUsd: Number(totalUsd.toFixed(4)),
    meanUsdPerSlice,
    totalTokens,
    totalSeconds: Number(totalSeconds.toFixed(1)),
    failovers,
    escalations,
    byModel,
    gateFailures,
    recurringGuards,
  };
}

function formatMarkdown(r) {
  if (!r.runsAnalyzed) {
    if (r.corruptedLogs) return `bieber-forge loop-report: 0 valid runs (${r.corruptedLogs} corrupted log file${r.corruptedLogs === 1 ? "" : "s"} skipped under .git/forge/loop-runs/).\n`;
    return "bieber-forge loop-report: no loop runs recorded under .git/forge/loop-runs/.\n";
  }
  const lines = [
    `Loop telemetry (${r.runsAnalyzed} run${r.runsAnalyzed === 1 ? "" : "s"}${r.corruptedLogs ? `, ${r.corruptedLogs} corrupted skipped` : ""}):`,
    `- Slices: ${r.slicesFirstPass}/${r.slicesAttempted} first-pass (${r.firstPassYield}% First-Pass Yield)`,
    `- Cost & time: $${r.totalUsd.toFixed(2)} total ($${r.meanUsdPerSlice.toFixed(2)}/slice)${r.totalTokens ? `, ${r.totalTokens} tokens` : ""}, ${r.totalSeconds}s total, ${r.failovers} quota failover(s), ${r.escalations} escalation(s)`,
    ...(Object.keys(r.byModel ?? {}).length
      ? [`- By runtime/model: ${Object.entries(r.byModel).map(([k, v]) => `${k} (${v.attempts}x, $${v.usd.toFixed(2)})`).join(", ")}`]
      : []),
    `- Gate failures: check=${r.gateFailures.check}, tamper=${r.gateFailures.tamper ?? 0}, testIntegrity=${r.gateFailures.testIntegrity}, arch=${r.gateFailures.arch}, ui=${r.gateFailures.ui}, holdout=${r.gateFailures.holdout}, reviewer=${r.gateFailures.reviewer}, lease=${r.gateFailures.lease}, postMerge=${r.gateFailures.postMerge}, error=${r.gateFailures.error}, blocked=${r.gateFailures.blocked}`,
  ];
  if (r.recurringGuards.length) {
    lines.push("- Recurring guard candidates for /bieber-forge:learn:");
    for (const g of r.recurringGuards) lines.push(`  * [${g.source} x${g.count}] ${g.pattern} -> ${g.suggestion}`);
  }
  return `${lines.join("\n")}\n`;
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  main(() => {
    const { values: v } = parseArgs({ options: { dir: { type: "string", default: "." }, all: { type: "boolean" }, json: { type: "boolean" } } });
    const report = analyzeLoopRuns(v.dir, { all: Boolean(v.all) });
    if (v.json) print(report);
    else process.stdout.write(formatMarkdown(report));
  });
}
