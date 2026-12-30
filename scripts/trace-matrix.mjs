// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Deterministic Requirements Traceability Matrix & PO Milestone Demo Bundle generator.
// Read-only (writes optional PO demo Markdown strictly under `<gitCommonDir>/forge/demos/`).
// Never executes holdout commands and never leaks holdout source, commands, or symptoms.
//
//   node scripts/trace-matrix.mjs --dir <project> [--milestone M1] [--write] [--json]
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { holdoutDir, locate } from "../templates/hooks/forge-common.mjs";
import { exists, forgeConfig, git, main, print, readText } from "./lib.mjs";
import { analyzeLoopRuns } from "./loop-report.mjs";
import { parseRoadmap } from "./roadmap-lib.mjs";

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const TEST_FILE_RE = /(?:^|\/)(?:__tests__|tests?|spec)\/|(?:\.(?:test|spec)\.[a-z0-9]+|_test\.go|Test\.(?:java|kt)|test_[^/]+\.py)$/i;

/** Reads ONLY non-sensitive metadata `{ id, req, slice, milestone }` from `<holdoutDir>/manifest.json`. */
export function readHoldoutMetadata(dir, config = {}) {
  if (config?.holdout === false) return [];
  const root = real(path.resolve(dir || "."));
  const place = locate(root);
  const hDir = holdoutDir(root, place, config);
  if (!hDir) return [];
  const manifestPath = path.join(hDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8").replace(/^\uFEFF/, ""));
    const scenarios = Array.isArray(parsed?.scenarios) ? parsed.scenarios : [];
    return scenarios
      .filter((s) => s && typeof s === "object" && typeof s.id === "string" && s.id.trim())
      .map((s) => ({
        id: s.id.trim(),
        req: typeof s.req === "string" ? s.req.trim() : null,
        slice: typeof s.slice === "string" ? s.slice.trim() : null,
        milestone: typeof s.milestone === "string" ? s.milestone.trim() : null,
      }));
  } catch {
    return [];
  }
}

/** Collects git commits matching `feat(<sliceId>):` (or `feat(<sliceId>)!:`) along with their changed files and changed test files. */
export function collectSliceCommits(dir) {
  const root = real(path.resolve(dir || "."));
  const map = new Map(); // lowerSliceId -> { commits: string[], files: Set, testFiles: Set }
  const out = git(root, "-c", "core.quotePath=false", "log", "--no-merges", "--relative", "--format=__COMMIT__%H%x09%s", "--name-only", "--", ".");
  if (!out) return new Map();

  let currentKey = null;
  for (const rawLine of out.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("__COMMIT__")) {
      const rest = line.slice("__COMMIT__".length);
      const tab = rest.indexOf("\t");
      const hash = tab === -1 ? rest : rest.slice(0, tab);
      const subject = tab === -1 ? "" : rest.slice(tab + 1);
      const m = subject.match(/^feat\(([A-Za-z0-9._-]+)\)!?\s*:/i);
      if (m) {
        currentKey = m[1].toLowerCase();
        if (!map.has(currentKey)) map.set(currentKey, { commits: [], files: new Set(), testFiles: new Set() });
        map.get(currentKey).commits.push(hash.slice(0, 7));
      } else {
        currentKey = null;
      }
      continue;
    }
    if (currentKey) {
      const rel = line.replace(/\\/g, "/");
      const entry = map.get(currentKey);
      entry.files.add(rel);
      if (TEST_FILE_RE.test(rel)) entry.testFiles.add(rel);
    }
  }

  const normalized = new Map();
  for (const [k, v] of map) {
    normalized.set(k, {
      commits: v.commits,
      files: [...v.files].sort(),
      testFiles: [...v.testFiles].sort(),
    });
  }
  return normalized;
}

/** The loop runs of this project, oldest first: `.git/forge/loop-runs/*.json` plus optional in-memory runs. */
function readLoopLogs(dir, extraRuns = []) {
  const root = real(path.resolve(dir || "."));
  const common = git(root, "rev-parse", "--git-common-dir") ?? git(root, "rev-parse", "--git-dir");
  const logDir = common ? path.resolve(root, common, "forge", "loop-runs") : null;
  const logs = [];
  for (const name of logDir && fs.existsSync(logDir) ? fs.readdirSync(logDir).filter((f) => f.endsWith(".json")).sort() : []) {
    try { logs.push(JSON.parse(fs.readFileSync(path.join(logDir, name), "utf8"))); } catch { /* ignore corrupted */ }
  }
  return [...logs, ...(Array.isArray(extraRuns) ? extraRuns : [])];
}

const NOTES_SHOWN = 5; // of each slice; the rest is folded, never dropped

/** Collects latest per-slice pass & holdout status, and what the worker and the reviewer reported. */
export function collectLoopSliceMap(dir, { extraRuns = [] } = {}) {
  const result = new Map(); // lowerSliceId -> { passed, checkPassed, holdoutPassed, notes?, lastMessage?, reviewSummary? }

  const ingest = (data) => {
    for (const r of Array.isArray(data?.runs) ? data.runs : []) {
      if (!r || typeof r !== "object" || !r.slice || r.aborted === true) continue;
      const key = String(r.slice).toLowerCase();
      result.set(key, {
        passed: r.passed === true,
        checkPassed: r.checkPassed === true,
        holdoutPassed: r.holdoutPassed !== undefined ? r.holdoutPassed : null,
        ...(Array.isArray(r.notes) ? { notes: r.notes.map(String) } : {}),
        ...(typeof r.lastMessage === "string" ? { lastMessage: r.lastMessage } : {}),
        ...(typeof r.reviewSummary === "string" ? { reviewSummary: r.reviewSummary } : {}),
        ...(r.pagesOpened > 0 ? { pagesOpened: r.pagesOpened } : {}),
      });
    }
  };

  for (const data of readLoopLogs(dir, extraRuns)) ingest(data);
  return result;
}

/** A scenario that names a slice belongs to that slice only. Without one it belongs to every slice of its requirement. */
const holdoutOf = (h, lowId, reqSet) => (h.slice ? h.slice.toLowerCase() === lowId : Boolean(h.req) && reqSet.has(h.req.toUpperCase()));

/**
 * Shared verification-evidence predicate used identically by `trace-matrix.mjs` and `audit.mjs` (`req-done-untested`).
 * Returns true if a `done` slice has test-file changes in its commits, a matching holdout scenario in a loop run whose holdouts passed, or a passing loop run.
 */
export function hasSliceEvidence({ sliceId, reqs = [], commitInfo = null, holdouts = [], loopSlice = null }) {
  if (commitInfo?.testFiles?.length) return true;
  const lowId = String(sliceId ?? "").toLowerCase();
  const reqSet = new Set((reqs ?? []).map((r) => r.toUpperCase()));
  const matchingHoldouts = (holdouts ?? []).filter((h) => holdoutOf(h, lowId, reqSet));
  if (matchingHoldouts.length && loopSlice?.holdoutPassed === true) return true;
  if (loopSlice?.passed === true && loopSlice?.checkPassed === true && loopSlice?.holdoutPassed !== false) return true;
  return false;
}

function parseBriefRequirements(markdown) {
  const clean = String(markdown ?? "").replace(/^\uFEFF/, "").replace(/<!--[\s\S]*?-->/g, "");
  const map = new Map();
  for (const rawLine of clean.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(/\b(REQ-\d+)\b/g)];
    if (!matches.length) continue;
    const isTable = /^\s*\|/.test(rawLine);
    const tableCells = isTable ? rawLine.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map((c) => c.trim()) : null;
    for (const m of matches) {
      const id = m[1].toUpperCase();
      if (map.has(id)) continue;
      let desc = "";
      if (tableCells) {
        const idx = tableCells.findIndex((c) => new RegExp(`\\b${id}\\b`, "i").test(c));
        const inline = idx >= 0 ? tableCells[idx].replace(new RegExp(`[*` + "`" + `]*\\b${id}\\b[*` + "`" + `]*[:\\s—–-]*`, "i"), "").trim() : "";
        desc = (inline || (idx >= 0 ? (tableCells[idx + 1] ?? "") : "")).trim().slice(0, 120);
      } else {
        desc = rawLine
          .replace(/^[\s\-*|]+/, "")
          .replace(new RegExp(`[*` + "`" + `]*\\b${id}\\b[*` + "`" + `]*[:\\s—–-]*`, "i"), "")
          .replace(/\|.*$/, "")
          .trim()
          .slice(0, 120);
      }
      map.set(id, desc || id);
    }
  }
  return map;
}

function writeDemoBundle(dir, milestoneId, markdown) {
  const root = real(path.resolve(dir || "."));
  const common = git(root, "rev-parse", "--git-common-dir") ?? git(root, "rev-parse", "--git-dir");
  const demoDir = common ? path.resolve(root, common, "forge", "demos") : path.join(os.tmpdir(), "forge-demos");
  fs.mkdirSync(demoDir, { recursive: true });
  const safeM = String(milestoneId || "all").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "all";
  const stamp = `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-${crypto.randomBytes(2).toString("hex")}`;
  const stampedPath = path.join(demoDir, `${safeM}-${stamp}.md`);
  const latestPath = path.join(demoDir, `${safeM}-latest.md`);
  fs.writeFileSync(stampedPath, markdown);
  const tmpLatest = `${latestPath}.${process.pid}.${crypto.randomBytes(2).toString("hex")}.tmp`;
  fs.writeFileSync(tmpLatest, markdown);
  fs.renameSync(tmpLatest, latestPath);
  return { bundlePath: stampedPath, latestBundlePath: latestPath };
}

/** Builds a machine-grounded Requirements Traceability Matrix and optional PO Milestone Demo Bundle. */
export function buildTraceMatrix(dir, { milestone = null, write = false, currentRun = null } = {}) {
  const root = real(path.resolve(dir || "."));
  const { mode, config } = forgeConfig(root);
  const docRoot = mode === "personal" ? ".claude" : "docs";
  const briefPath = exists(root, `${docRoot}/project-brief.md`)
    ? `${docRoot}/project-brief.md`
    : ["docs/project-brief.md", ".claude/project-brief.md"].find((f) => exists(root, f)) ?? null;
  const roadmapPath = exists(root, `${docRoot}/roadmap.md`)
    ? `${docRoot}/roadmap.md`
    : ["docs/roadmap.md", ".claude/roadmap.md"].find((f) => exists(root, f)) ?? null;

  const briefReqs = briefPath ? parseBriefRequirements(readText(path.join(root, briefPath))) : new Map();
  const roadmap = roadmapPath ? parseRoadmap(readText(path.join(root, roadmapPath)) ?? "") : { status: "unknown", milestones: [] };
  const scopedMilestones = milestone
    ? roadmap.milestones.filter((m) => m.id.toLowerCase() === milestone.toLowerCase())
    : roadmap.milestones;

  const extraRuns = currentRun ? [currentRun] : [];
  const sliceCommits = collectSliceCommits(root);
  const holdouts = readHoldoutMetadata(root, config);
  const loopSlices = collectLoopSliceMap(root, { extraRuns });
  const rawTelemetry = analyzeLoopRuns(root, { all: true, extraRuns });
  const telemetry = {
    ...rawTelemetry,
    // Strip holdout-sourced recurringGuards so symptomOnFail never leaks via trace-matrix output.
    recurringGuards: (rawTelemetry.recurringGuards ?? []).filter((g) => g.source !== "holdout"),
  };

  const allRoadmapReqs = new Set();
  for (const m of roadmap.milestones) {
    for (const s of m.slices) for (const req of s.reqs) allRoadmapReqs.add(req.toUpperCase());
  }

  // A milestone reaches its demo only after all of its scenarios passed.
  const demoed = new Set(readLoopLogs(root, extraRuns).filter((l) => l?.outcome === "milestone_demo").map((l) => String(l.milestone).toLowerCase()));
  const holdoutRan = (h) => {
    const own = h.slice ? loopSlices.get(h.slice.toLowerCase())?.holdoutPassed : null;
    return typeof own === "boolean" ? own : h.milestone ? demoed.has(h.milestone.toLowerCase()) : !h.slice && demoed.size > 0;
  };

  const scoped = new Set(scopedMilestones);
  const slices = [];
  const reqToSlices = new Map(); // only the slices in scope
  const elsewhere = new Map(); // the slices of the same requirement in other milestones

  for (const m of roadmap.milestones) {
    for (const s of m.slices) {
      const lowId = s.id.toLowerCase();
      const commitInfo = sliceCommits.get(lowId) ?? { commits: [], files: [], testFiles: [] };
      const loopSlice = loopSlices.get(lowId) ?? null;
      const reqSet = new Set(s.reqs.map((r) => r.toUpperCase()));
      const matchingHoldouts = holdouts
        .filter((h) => holdoutOf(h, lowId, reqSet))
        .map((h) => h.id);
      const loopPassed = Boolean(loopSlice?.passed === true && loopSlice?.checkPassed === true && loopSlice?.holdoutPassed !== false);
      const evidence = hasSliceEvidence({ sliceId: s.id, reqs: s.reqs, commitInfo, holdouts, loopSlice });
      const entry = {
        milestone: m.id,
        id: s.id,
        goal: s.goal,
        reqs: s.reqs,
        risk: s.risk,
        status: s.status,
        demoCriteria: s.demoCriteria,
        commits: commitInfo.commits,
        testFiles: commitInfo.testFiles,
        holdouts: [...new Set(matchingHoldouts)],
        loopPassed,
        hasEvidence: evidence,
        report: loopSlice?.passed && { notes: loopSlice.notes ?? null, lastMessage: loopSlice.lastMessage ?? null, reviewSummary: loopSlice.reviewSummary ?? null, pagesOpened: loopSlice.pagesOpened ?? 0 },
      };
      if (scoped.has(m)) slices.push(entry);
      const target = scoped.has(m) ? reqToSlices : elsewhere;
      for (const req of s.reqs) {
        const key = req.toUpperCase();
        if (!target.has(key)) target.set(key, []);
        target.get(key).push(entry);
      }
    }
  }

  const reqIds = [...new Set([...briefReqs.keys(), ...reqToSlices.keys()])].sort();
  const requirements = [];
  for (const id of reqIds) {
    const mapped = reqToSlices.get(id) ?? [];
    const rest = elsewhere.get(id) ?? [];
    const openSlices = rest.filter((s) => s.status !== "done").map((s) => s.id);
    const reqHoldouts = [...new Set([
      ...holdouts.filter((h) => h.req && h.req.toUpperCase() === id).map((h) => h.id),
      ...mapped.flatMap((s) => s.holdouts),
    ])];
    const commits = [...new Set(mapped.flatMap((s) => s.commits))];
    const testFiles = [...new Set(mapped.flatMap((s) => s.testFiles))];

    let status;
    if (!mapped.length) {
      status = allRoadmapReqs.has(id) ? "other_milestone" : "orphan";
    } else if (mapped.every((s) => s.status === "done")) {
      status = ![...mapped, ...rest.filter((s) => s.status === "done")].every((s) => s.hasEvidence) ? "unverified_done" : openSlices.length ? "partial" : "verified";
    } else if (mapped.some((s) => s.status === "blocked")) {
      status = "blocked";
    } else if (mapped.some((s) => s.status === "in_progress" || s.status === "done")) {
      status = "in_progress";
    } else {
      status = "todo";
    }

    if (status === "other_milestone") continue;
    requirements.push({
      id,
      description: briefReqs.get(id) ?? id,
      slices: mapped.map((s) => s.id),
      commits,
      testFiles,
      holdouts: reqHoldouts,
      holdoutsPassed: reqHoldouts.filter((h) => holdouts.some((x) => x.id === h && holdoutRan(x))),
      openSlices,
      loopPassed: mapped.some((s) => s.loopPassed),
      status,
    });
  }

  const summary = {
    totalRequirements: requirements.length,
    verified: requirements.filter((r) => r.status === "verified").length,
    partial: requirements.filter((r) => r.status === "partial").length,
    unverifiedDone: requirements.filter((r) => r.status === "unverified_done").length,
    inProgress: requirements.filter((r) => r.status === "in_progress").length,
    todo: requirements.filter((r) => r.status === "todo").length,
    blocked: requirements.filter((r) => r.status === "blocked").length,
    orphan: requirements.filter((r) => r.status === "orphan").length,
    slicesTotal: slices.length,
    slicesDone: slices.filter((s) => s.status === "done").length,
  };

  // What the people-facing part of each session said. Without it "verified" hides what nobody could try.
  const quote = (text) => text.split(/\r?\n/).map((l) => `  > ${l}`.trimEnd());
  let points = 0;
  const reports = slices.filter((s) => s.status === "done").flatMap(({ id, report }) => {
    if (!report) return [`- ${id}: built outside the loop, so there is no report. Ask the session that built it.`];
    const lines = [];
    if (report.notes) {
      const all = report.notes.map((n) => `- ${id}: ${n}`);
      const rest = all.slice(NOTES_SHOWN);
      lines.push(...all.slice(0, NOTES_SHOWN), ...(rest.length ? [`<details><summary>${id}: ${rest.length} more</summary>`, "", ...rest, "", "</details>", ""] : []));
    }
    else if (report.lastMessage) lines.push(`- ${id}, last message of the worker:`, ...quote(report.lastMessage));
    if (report.reviewSummary) lines.push(`- ${id}, summary of the reviewer:`, ...quote(report.reviewSummary));
    points += (report.notes?.length ?? (report.lastMessage ? 1 : 0)) + (report.reviewSummary ? 1 : 0);
    return lines.length ? lines : [`- ${id}: nothing reported`];
  });

  // Only a project with an interface hears about pages.
  const opened = slices.filter((s) => s.report?.pagesOpened).map((s) => `${s.id} (${s.report.pagesOpened})`);
  const hasUi = Boolean(config.ui) || ["docs", ".claude"].some((d) => fs.existsSync(path.join(root, d, "design-system.md")));
  const pagesLine = opened.length
    ? `Pages opened in a browser by the gate: ${opened.join(", ")}. It finds broken layout. How the pages look is for you to judge.`
    : "**No gate opened a page in a browser.** Look at every screen on a phone and on a computer before you sign off.";

  const generatedAt = new Date().toISOString();
  const titleM = milestone || (scopedMilestones.length === 1 ? scopedMilestones[0].id : "All Milestones");
  const mdLines = [
    `# PO Milestone Demo Bundle: ${titleM}`,
    "",
    `Generated: ${generatedAt}`,
    "",
    "## Executive Summary",
    "",
    `- Requirements verified: **${summary.verified}/${summary.totalRequirements}** (partial: ${summary.partial}, unverified_done: ${summary.unverifiedDone}, orphan: ${summary.orphan}, remaining: ${summary.inProgress + summary.todo + summary.blocked})`,
    `- Slices done: **${summary.slicesDone}/${summary.slicesTotal}**`,
    `- Loop telemetry: ${telemetry.runsAnalyzed} run(s), ${telemetry.firstPassYield}% First-Pass Yield, $${telemetry.totalUsd.toFixed(2)} total, ${telemetry.totalSeconds}s`,
    "",
    "## What the Builders Report",
    "",
    `Points reported by workers and reviewers: **${points}**. \`verified\` below means that automated checks passed. It does not mean that a person tried it. Each point was written when its slice was finished, so a later slice may have settled it.`,
    "",
    ...(hasUi && slices.some((s) => s.status === "done") ? [pagesLine, ""] : []),
    ...reports,
    "",
    "## Requirements Traceability",
    "",
    "| Requirement | What it asks | Slices | Commits | Tests / Holdouts | Status |",
    "| --- | --- | --- | --- | --- | --- |",
    ...requirements.map((r) => {
      const proofs = [
        ...(r.testFiles.length ? [`${r.testFiles.length} test file(s)`] : []),
        ...(r.holdoutsPassed.length ? [`holdouts passed: ${r.holdoutsPassed.join(", ")}`] : []),
        ...(r.holdouts.length > r.holdoutsPassed.length ? [`holdouts not run: ${r.holdouts.filter((h) => !r.holdoutsPassed.includes(h)).join(", ")}`] : []),
        ...(r.loopPassed ? ["loop run passed"] : []),
      ].join("; ") || "none";
      const asks = r.description === r.id ? "-" : r.description.replace(/\|/g, "\\|");
      return `| ${r.id} | ${asks} | ${r.slices.join(", ") || "-"} | ${r.commits.join(", ") || "-"} | ${proofs} | ${r.status}${r.status === "partial" ? `: ${r.openSlices.join(", ")} ${r.openSlices.length > 1 ? "are" : "is"} open` : ""} |`;
    }),
    "",
    "## How to Try It",
    "",
    ...slices.filter((s) => s.status === "done").map((s) => `- ${s.id}: ${s.demoCriteria || s.goal}`),
    ...(config.check?.command ? [`- Full check: \`${config.check.command}\``] : []),
    "",
    "## 6-Gate Proof Summary",
    "",
    `- Gate failure counts across runs: check=${telemetry.gateFailures.check}, tamper=${telemetry.gateFailures.tamper ?? 0}, testIntegrity=${telemetry.gateFailures.testIntegrity}, arch=${telemetry.gateFailures.arch}, ui=${telemetry.gateFailures.ui}, holdout=${telemetry.gateFailures.holdout}, reviewer=${telemetry.gateFailures.reviewer}, lease=${telemetry.gateFailures.lease ?? 0}, postMerge=${telemetry.gateFailures.postMerge}`,
    "",
    "## PO Sign-Off Checklist",
    "",
    "- [ ] Every `REQ-xx` above matches product intent on the running app",
    "- [ ] Every point under \"What the Builders Report\" was tried or is accepted",
    "- [ ] All `unverified_done` / `orphan` items (if any) are resolved or explicitly deferred",
    "- [ ] Decision: **Go** (advance milestone / release) or **Changes requested**",
    "",
  ];
  const markdown = mdLines.join("\n");

  const written = write ? writeDemoBundle(root, milestone || (scopedMilestones[0]?.id ?? "all"), markdown) : {};
  return {
    milestone: milestone || (scopedMilestones.length === 1 ? scopedMilestones[0].id : null),
    generatedAt,
    summary,
    requirements,
    slices,
    telemetry,
    markdown,
    ...written,
  };
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  main(() => {
    const { values: v } = parseArgs({
      options: {
        dir: { type: "string", default: "." },
        milestone: { type: "string" },
        write: { type: "boolean" },
        json: { type: "boolean" },
      },
    });
    const res = buildTraceMatrix(v.dir, { milestone: v.milestone ?? null, write: Boolean(v.write) });
    if (v.json) print(res);
    else {
      process.stdout.write(res.markdown);
      if (res.bundlePath) process.stdout.write(`\nSaved PO Demo Bundle: ${res.bundlePath}\n`);
    }
  });
}
