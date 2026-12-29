// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Claude-first fresh-context Ralph Loop orchestrator (1 Slice = 1 fresh claude -p session).
// Reads an approved roadmap.md, executes slices one at a time with deterministic backpressure
// (project check + blind forge-holdout.mjs + 1 independent reviewer pass for large slices),
// enforces hard cost/retry/Red-Zone safety rails, and halts cleanly at the PO Milestone Demo Gate.
//
//   node scripts/factory-loop.mjs --dir <project> [--milestone M1] [--max-slices 5]
//        [--max-retries 2] [--max-usd 10] [--slice-max-usd 3] [--model sonnet]
//        [--reviewer-model opus] [--permission-mode acceptEdits] [--allow-dirty] [--dry-run] [--json]
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { exists, forgeConfig, git, print, readText } from "./lib.mjs";
import { nextSlice, parseRoadmap } from "./roadmap-lib.mjs";
import {
  createClaudeAdapter,
  createCodexAdapter,
  createFailoverAdapter,
  parseClaudeResult,
  pickWindowsBin,
} from "./runner-adapters.mjs";
import { commitSlice, copyPersonalSetupToWorktree, createLoopWorktree, removeLoopWorktree, rollbackToCommit } from "./worktree-lib.mjs";

export { createClaudeAdapter, createCodexAdapter, createFailoverAdapter, parseClaudeResult };
export const pickWindowsClaudeBin = (lines, fallback = "claude") => pickWindowsBin(lines, fallback);

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WINDOWS = process.platform === "win32";
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };

async function runCheck(dir, checkConfig, env = {}) {
  if (!checkConfig || checkConfig === false || !checkConfig.command) return { ok: true, output: "" };
  const cmd = (WINDOWS && checkConfig.windows) || checkConfig.command;
  const limit = Math.max(5, Number(checkConfig.timeoutSeconds) || 600);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-loop-check-"));
  const files = ["out", "err"].map((n) => path.join(tmpDir, n));
  const handles = files.map((f) => fs.openSync(f, "w"));
  const child = spawn(cmd, {
    cwd: dir,
    shell: true,
    stdio: ["ignore", ...handles],
    detached: !WINDOWS,
    windowsHide: true,
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CLAUDE_PROJECT_DIR: dir, ...env },
  });
  const kill = (sig) => {
    if (!child.pid) return;
    if (WINDOWS) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    else try { process.kill(-child.pid, sig); } catch { /* gone */ }
  };
  try {
    const exit = new Promise((resolve) => { child.on("error", () => resolve(127)); child.on("exit", (c) => resolve(c ?? 1)); });
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve("late"), limit * 1000); });
    let code = await Promise.race([exit, late]);
    clearTimeout(timer);
    if (code === "late") {
      kill("SIGTERM");
      await Promise.race([exit, new Promise((r) => setTimeout(r, 2000))]);
      kill("SIGKILL");
      return { ok: false, output: `Project check timed out after ${limit}s (${cmd})` };
    }
    if (code === 0) return { ok: true, output: "" };
    const tail = files.map((f) => { try { return fs.readFileSync(f, "utf8").slice(-2000).trim(); } catch { return ""; } }).filter(Boolean).join("\n").slice(-2000);
    return { ok: false, output: `Project check failed (${cmd}):\n${tail}` };
  } finally {
    for (const h of handles) { try { fs.closeSync(h); } catch { /* closed */ } }
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* best-effort */ }
  }
}

function runArchCheck(dir, archConfig, projectDir, env = {}) {
  if (!archConfig || archConfig === false) return { ok: true, violations: [] };
  const localScript = path.join(dir, ".claude", "hooks", "forge-arch.mjs");
  const script = fs.existsSync(localScript) ? localScript : path.join(PLUGIN_ROOT, "templates", "hooks", "forge-arch.mjs");
  const args = [script, "--json", ...(script === localScript ? [] : ["--dir", dir])];
  const r = spawnSync("node", args, {
    cwd: dir,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir || dir, ...env },
  });
  let data = null;
  try { data = JSON.parse(r.stdout); } catch { /* handled below */ }
  if (r.status === 0 && (data?.status === "pass" || data?.status === "empty")) return { ok: true, violations: [] };
  if (data?.status === "fail") {
    const msgs = (data.violations ?? []).map((v) => `[${v.rule}] ${v.message}`);
    return { ok: false, violations: msgs };
  }
  return { ok: false, violations: [data?.error || "Architecture fitness check returned invalid or empty output"] };
}

function runBlindHoldout(dir, flag, value, projectDir, env = {}) {
  const localScript = path.join(dir, ".claude", "hooks", "forge-holdout.mjs");
  const script = fs.existsSync(localScript) ? localScript : path.join(PLUGIN_ROOT, "templates", "hooks", "forge-holdout.mjs");
  const args = [script, ...(script === localScript ? [] : ["--dir", dir]), flag, value, "--json"];
  const r = spawnSync("node", args, {
    cwd: dir,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir || dir, ...env },
  });
  if (r.status === 0) return { ok: true, symptoms: [] };
  try {
    const data = JSON.parse(r.stdout);
    if (data.status === "fail") {
      const symptoms = (data.results ?? []).filter((x) => !x.passed).map((x) => `${x.id}${x.req ? ` (${x.req})` : ""}: ${x.symptom}`);
      return { ok: false, symptoms };
    }
    return { ok: false, symptoms: [data.error || "Holdout runner failed"] };
  } catch {
    return { ok: false, symptoms: ["Holdout runner failed with unreadable output"] };
  }
}

function readHandoffState(dir) {
  const body = readText(path.join(dir, ".claude", "HANDOFF.md")) ?? "";
  const state = (body.match(/^State:\s*(\S+)/mi)?.[1] ?? "").toLowerCase();
  const head = body.match(/^##\s+Open PO Questions \/ Blockers[ \t]*\r?\n/mi);
  let blockers = "";
  if (head) {
    const rest = body.slice(head.index + head[0].length);
    const nextHeading = rest.search(/^##\s/m);
    const section = nextHeading === -1 ? rest : rest.slice(0, nextHeading);
    blockers = oneLine(section, 280);
  }
  return { state, body, blockers };
}

const oneLine = (text, cap = 280) =>
  String(text || "").replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim().slice(0, cap);

function writeHandoffStatus(dir, { state, milestone, slice, reason, branch }) {
  const file = path.join(dir, ".claude", "HANDOFF.md");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const now = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const summary = oneLine(reason || "see loop run log", 280);
  const lines = [
    "# Handoff",
    "",
    `Updated: ${now} (factory-loop)`,
    `State: ${state}`,
    `Milestone: ${milestone ?? "none"}`,
    `Slice: ${slice ?? "none"}`,
    `Branch: ${branch ?? "unknown"}`,
    "",
    "## Exact Next Step",
    "",
    state === "milestone_demo"
      ? `- Review PO Milestone Demo for ${milestone} and approve moving to the next milestone.`
      : `- Resolve blocker and re-run factory-loop (details in .git/forge/loop-runs/).`,
    "",
    "## Open PO Questions / Blockers",
    "",
    `- ${state === "milestone_demo" ? "PO sign-off for Milestone Demo" : summary}`,
    "",
  ];
  fs.writeFileSync(file, lines.join("\n"));
}

function writeRunLog(dir, payload) {
  const commonDir = git(dir, "rev-parse", "--git-common-dir") ?? git(dir, "rev-parse", "--git-dir");
  const logDir = commonDir ? path.resolve(dir, commonDir, "forge", "loop-runs") : path.join(os.tmpdir(), "forge-loop-runs");
  fs.mkdirSync(logDir, { recursive: true });
  const stamp = `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}-${crypto.randomBytes(2).toString("hex")}`;
  const file = path.join(logDir, `${stamp}.json`);
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`);
  return file;
}

function findSlice(roadmap, milestoneId, sliceId) {
  const m = roadmap.milestones.find((x) => x.id.toLowerCase() === milestoneId.toLowerCase());
  return m?.slices.find((s) => s.id.toLowerCase() === sliceId.toLowerCase()) ?? null;
}

function revertSliceToInProgress(roadmapPath, sliceId) {
  const text = readText(roadmapPath);
  if (!text) return;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const stripMd = (s) => s.trim().replace(/^[`*\s]+|[`*\s]+$/g, "");
  let inComment = false;
  let statusIdx = -1;
  let sliceIdx = -1;
  let changed = false;
  const lines = text.split(/\r?\n/).map((line) => {
    if (inComment) {
      if (line.includes("-->")) inComment = false;
      return line;
    }
    if (/^\s*<!--/.test(line)) {
      if (!line.includes("-->")) inComment = true;
      return line;
    }
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) {
      statusIdx = -1;
      sliceIdx = -1;
      return line;
    }
    const hasTrailing = trimmed.endsWith("|");
    const rawCells = trimmed.slice(1, hasTrailing ? -1 : undefined).split("|");
    if (rawCells.every((c) => /^\s*:?-+:?\s*$/.test(c))) return line;
    if (statusIdx === -1) {
      const headers = rawCells.map((c) => stripMd(c).toLowerCase());
      sliceIdx = headers.findIndex((h) => h === "slice" || h === "slice id");
      statusIdx = headers.findIndex((h) => h === "status");
      return line;
    }
    if (sliceIdx >= 0 && statusIdx >= 0 && rawCells.length > Math.max(sliceIdx, statusIdx)) {
      if (stripMd(rawCells[sliceIdx]).toLowerCase() === sliceId.toLowerCase() && stripMd(rawCells[statusIdx]).toLowerCase() === "done") {
        rawCells[statusIdx] = rawCells[statusIdx].replace(/[`*]*done[`*]*/i, "in_progress");
        changed = true;
        return `|${rawCells.join("|")}${hasTrailing ? "|" : ""}`;
      }
    }
    return line;
  });
  if (changed) fs.writeFileSync(roadmapPath, lines.join(eol));
}

function buildSlicePrompt({ milestone, slice, roadmapRel, retryNote, mode }) {
  const instrFile = mode === "personal" ? "CLAUDE.local.md" : "AGENTS.md";
  const parts = [
    `Execute Slice ${slice.id} (${slice.goal}) in Milestone ${milestone.id} from ${roadmapRel}.`,
    `Requirements: ${slice.reqs.length ? slice.reqs.join(", ") : "see roadmap"}.`,
    `PO Demo Criteria: ${slice.demoCriteria || "see roadmap"}.`,
    `Follow ${instrFile}, .claude/HANDOFF.md, and bieber-forge:work (fresh-context Ralph Loop iteration: complete ONLY this one slice, keep checks green, update roadmap status to done, update .claude/HANDOFF.md, and stop).`,
    "If you hit an [OPEN] product ambiguity or a Red Zone requiring PO approval, set State: blocked in .claude/HANDOFF.md with the exact PO question and stop immediately.",
  ];
  if (retryNote) parts.push(`Previous attempt failed verification:\n${retryNote}\nFix the root cause without weakening tests.`);
  return parts.join("\n\n");
}

function validateNumber(name, value, min) {
  if (!Number.isFinite(value) || value < min) throw new Error(`${name} must be a finite number >= ${min}, got ${value}`);
}

export async function runFactoryLoop({
  dir,
  milestone = null,
  maxSlices = 5,
  maxRetries = 2,
  maxUsd = 10,
  sliceMaxUsd = 3,
  allowDirty = false,
  dryRun = false,
  worktree = false,
  worktreeBranch = null,
  commitSlices = null,
  rollbackOnFail = false,
  env = {},
  runner,
} = {}) {
  validateNumber("maxSlices", maxSlices, 1);
  validateNumber("maxRetries", maxRetries, 0);
  validateNumber("maxUsd", maxUsd, 0.01);
  validateNumber("sliceMaxUsd", sliceMaxUsd, 0.01);

  const callerRoot = path.resolve(dir || ".");
  const { mode, config } = forgeConfig(callerRoot);
  const docRoot = mode === "personal" ? ".claude" : "docs";
  const roadmapRel = `${docRoot}/roadmap.md`;
  const callerRoadmapPath = path.join(callerRoot, roadmapRel);
  if (!exists(callerRoot, roadmapRel)) throw new Error(`No roadmap found at ${roadmapRel}. Run /bieber-forge:design first.`);

  const initialRoadmap = parseRoadmap(readText(callerRoadmapPath));
  if (initialRoadmap.status !== "approved") {
    throw new Error(`${roadmapRel} has Status: ${initialRoadmap.status}. PO approval ("Status: approved") is required before running factory-loop.`);
  }
  if (milestone && !initialRoadmap.milestones.some((m) => m.id.toLowerCase() === milestone.toLowerCase())) {
    throw new Error(`Milestone "${milestone}" was not found in ${roadmapRel}. Available: ${initialRoadmap.milestones.map((m) => m.id).join(", ") || "none"}`);
  }

  const isRepo = git(callerRoot, "rev-parse", "--git-dir") !== null;
  const shouldCommitSlices = commitSlices ?? Boolean(worktree);
  if (rollbackOnFail && !shouldCommitSlices) {
    throw new Error("--rollback-on-fail requires --commit-slices (enabled by default with --worktree) so previously completed slices and uncommitted work cannot be destroyed.");
  }
  if (rollbackOnFail && allowDirty && !worktree) {
    throw new Error("--rollback-on-fail cannot be combined with --allow-dirty outside --worktree.");
  }
  if (isRepo && !allowDirty && !dryRun && !worktree) {
    const dirty = git(callerRoot, "status", "--porcelain", "-z", "-uall", "--", ".");
    if (dirty) throw new Error("Working tree has uncommitted changes. Commit or stash them, or pass --allow-dirty.");
  }
  if (isRepo && worktree && !dryRun && !allowDirty && mode !== "personal") {
    const dirtyCfg = git(callerRoot, "status", "--porcelain", "-z", "--", roadmapRel, ".claude/forge.json");
    if (dirtyCfg) throw new Error(`${roadmapRel} or .claude/forge.json has uncommitted changes. Commit them before running --worktree so the worktree does not run stale HEAD config.`);
  }

  if (dryRun) {
    const firstPick = nextSlice(initialRoadmap, milestone);
    const targetM = milestone
      ? initialRoadmap.milestones.find((m) => m.id.toLowerCase() === milestone.toLowerCase())
      : firstPick?.milestone;
    const ordered = targetM
      ? [
        ...targetM.slices.filter((s) => s.status === "in_progress"),
        ...targetM.slices.filter((s) => s.status === "todo"),
      ].map((s) => s.id).slice(0, maxSlices)
      : [];
    return { outcome: "dry_run", milestone: targetM?.id ?? milestone, planned: ordered, spent: 0, runs: [] };
  }

  let wtInfo = null;
  if (worktree) {
    const firstM = milestone || nextSlice(initialRoadmap, null)?.milestone?.id || "loop";
    wtInfo = createLoopWorktree(callerRoot, { milestone: firstM, branch: worktreeBranch });
    if (mode === "personal") copyPersonalSetupToWorktree(callerRoot, wtInfo.worktreeDir);
  }
  const root = wtInfo ? wtInfo.worktreeDir : callerRoot;
  const roadmapPath = path.join(root, roadmapRel);
  if (worktree) {
    const wtRoadmap = parseRoadmap(readText(roadmapPath));
    if (wtRoadmap.status !== "approved") {
      removeLoopWorktree(callerRoot, wtInfo.worktreeRoot, wtInfo.branch);
      throw new Error(`Worktree ${roadmapRel} has Status: ${wtRoadmap.status}. Commit approved ${roadmapRel} before running --worktree.`);
    }
  }
  const branch = isRepo ? (wtInfo?.branch || git(root, "branch", "--show-current") || "detached") : "no-git";
  const wtMeta = wtInfo ? { worktreeDir: wtInfo.worktreeDir, worktreeBranch: wtInfo.branch, copiedInclude: wtInfo.copiedFiles, skippedUnsafeInclude: wtInfo.skippedUnsafe } : {};

  const finalize = (payload) => {
    const full = { ...payload, ...wtMeta };
    full.logFile = writeRunLog(callerRoot, full);
    return full;
  };

  const adapter = runner || createClaudeAdapter();
  const runs = [];
  let spent = 0;
  let slicesCompleted = 0;
  let activeMilestoneId = milestone;

  while (slicesCompleted < maxSlices) {
    const roadmap = parseRoadmap(readText(roadmapPath));
    const pick = nextSlice(roadmap, activeMilestoneId);
    if (!pick) {
      const scope = activeMilestoneId
        ? roadmap.milestones.filter((m) => m.id.toLowerCase() === activeMilestoneId.toLowerCase())
        : roadmap.milestones;
      const blockedM = scope.find((m) => m.slices.some((s) => s.status !== "done"));
      if (blockedM) {
        const unfinished = blockedM.slices.filter((s) => s.status !== "done");
        const reason = `Milestone ${blockedM.id} has unfinished non-runnable slice(s): ${unfinished.map((s) => `${s.id} (${s.status})`).join(", ")}`;
        writeHandoffStatus(root, { state: "blocked", milestone: blockedM.id, slice: unfinished[0].id, reason, branch });
        return finalize({ outcome: "blocked", milestone: blockedM.id, reason, spent, runs });
      }
      const targetM = scope.at(-1);
      if (!targetM || !targetM.slices.length) {
        const mId = targetM?.id || activeMilestoneId || "none";
        const reason = `No slices found in ${roadmapRel} for milestone "${mId}".`;
        writeHandoffStatus(root, { state: "blocked", milestone: mId, slice: "none", reason, branch });
        return finalize({ outcome: "blocked", milestone: mId, reason, spent, runs });
      }
      const mId = targetM.id;
      if (config.holdout !== false) {
        const mHoldout = runBlindHoldout(root, "--milestone", mId, callerRoot, env);
        if (!mHoldout.ok) {
          const reason = `Milestone ${mId} holdout failed: ${mHoldout.symptoms.join("; ")}`;
          writeHandoffStatus(root, { state: "blocked", milestone: mId, slice: "milestone", reason, branch });
          return finalize({ outcome: "blocked", milestone: mId, reason, spent, runs });
        }
      }
      const demoSummary = targetM.slices.map((s) => `${s.id} (${s.reqs.join(",") || "no REQ"}): ${s.demoCriteria || s.goal}`).join("; ");
      writeHandoffStatus(root, { state: "milestone_demo", milestone: mId, slice: "complete", branch });
      return finalize({ outcome: "milestone_demo", milestone: mId, demoSummary, spent, runs });
    }

    activeMilestoneId = pick.milestone.id;
    const slice = pick.slice;
    const remaining = maxUsd - spent;
    if (remaining <= 0 || remaining < Math.min(sliceMaxUsd, 0.25)) {
      return finalize({ outcome: "budget_reached", milestone: activeMilestoneId, nextSlice: slice.id, spent, runs });
    }

    const baseCommit = isRepo ? git(root, "rev-parse", "HEAD") : null;
    let lastSymptom = "";
    let reviewed = false;
    let sliceOk = false;

    for (let attempt = 1; attempt <= 1 + maxRetries; attempt++) {
      if (spent >= maxUsd) {
        revertSliceToInProgress(roadmapPath, slice.id);
        return finalize({ outcome: "budget_reached", milestone: activeMilestoneId, nextSlice: slice.id, spent, runs });
      }

      const prompt = buildSlicePrompt({ milestone: pick.milestone, slice, roadmapRel, retryNote: lastSymptom, mode });
      const attemptBudget = Math.min(sliceMaxUsd, Math.max(0.01, maxUsd - spent));
      const res = await adapter.runSlice({ dir: root, milestone: pick.milestone, slice, prompt, maxUsd: attemptBudget, attempt });
      spent += res?.usd ?? 0;
      const record = {
        milestone: activeMilestoneId,
        slice: slice.id,
        attempt,
        usd: res?.usd ?? 0,
        seconds: res?.seconds ?? 0,
        runtime: res?.runtime ?? adapter.name ?? "claude",
        ...(res?.tokens ? { tokens: res.tokens } : {}),
        ...(res?.failoverFrom ? { failoverFrom: res.failoverFrom, failoverTo: res.failoverTo } : {}),
        error: res?.error ?? null,
        passed: false,
      };
      runs.push(record);

      if (res?.error) {
        revertSliceToInProgress(roadmapPath, slice.id);
        lastSymptom = `Session error: ${res.error}`;
        continue;
      }

      const handoff = readHandoffState(root);
      if (handoff.state === "blocked") {
        revertSliceToInProgress(roadmapPath, slice.id);
        const reason = handoff.blockers || "Slice declared State: blocked in .claude/HANDOFF.md";
        return finalize({ outcome: "blocked", milestone: activeMilestoneId, slice: slice.id, reason, blockerSummary: handoff.blockers, spent, runs });
      }

      const chk = await runCheck(root, config.check, env);
      if (!chk.ok) {
        revertSliceToInProgress(roadmapPath, slice.id);
        record.checkPassed = false;
        lastSymptom = chk.output;
        continue;
      }
      record.checkPassed = true;

      if (config.arch && config.arch !== false) {
        const arch = runArchCheck(root, config.arch, callerRoot, env);
        if (!arch.ok) {
          revertSliceToInProgress(roadmapPath, slice.id);
          record.archPassed = false;
          record.archViolations = arch.violations.slice(0, 15);
          lastSymptom = `Architecture fitness check failed:\n- ${arch.violations.slice(0, 15).join("\n- ")}`;
          continue;
        }
        record.archPassed = true;
      }

      if (config.holdout !== false) {
        const hold = runBlindHoldout(root, "--slice", slice.id, callerRoot, env);
        if (!hold.ok) {
          revertSliceToInProgress(roadmapPath, slice.id);
          record.holdoutPassed = false;
          record.holdoutSymptoms = hold.symptoms;
          lastSymptom = `Hidden PO holdout scenario(s) failed:\n- ${hold.symptoms.join("\n- ")}`;
          continue;
        }
        record.holdoutPassed = true;
      }

      const updated = parseRoadmap(readText(roadmapPath));
      const updatedSlice = findSlice(updated, activeMilestoneId, slice.id);
      if (!updatedSlice || updatedSlice.status !== "done") {
        lastSymptom = `Checks passed, but ${roadmapRel} marks Slice ${slice.id} as "${updatedSlice?.status ?? "missing"}" instead of "done".`;
        continue;
      }

      if (slice.risk === "large" && !reviewed && typeof adapter.runReviewer === "function") {
        if (spent >= maxUsd) {
          revertSliceToInProgress(roadmapPath, slice.id);
          return finalize({ outcome: "budget_reached", milestone: activeMilestoneId, nextSlice: slice.id, spent, runs });
        }
        const revBudget = Math.min(sliceMaxUsd, Math.max(0.01, maxUsd - spent));
        const rev = await adapter.runReviewer({ dir: root, milestone: pick.milestone, slice, baseCommit, maxUsd: revBudget });
        spent += rev?.usd ?? 0;
        record.reviewSeconds = rev?.seconds ?? 0;
        if (rev?.runtime) record.reviewRuntime = rev.runtime;
        if (rev?.failoverFrom) {
          record.reviewFailoverFrom = rev.failoverFrom;
          record.reviewFailoverTo = rev.failoverTo;
        }
        if (rev?.error) {
          // Reviewer runtime failure does NOT mark slice as reviewed; retry must still run review.
          revertSliceToInProgress(roadmapPath, slice.id);
          record.reviewError = rev.error;
          lastSymptom = `Independent reviewer errored (will re-run review after retry): ${rev.error}`;
          continue;
        }
        reviewed = true;
        record.reviewReady = Boolean(rev?.ready);
        if (!rev?.ready) {
          revertSliceToInProgress(roadmapPath, slice.id);
          lastSymptom = `Independent reviewer reported not ready:\n${rev?.findings || "unresolved findings"}`;
          continue;
        }
      }

      sliceOk = true;
      break;
    }

    if (!sliceOk) {
      if (rollbackOnFail && isRepo && baseCommit) rollbackToCommit(root, baseCommit);
      else revertSliceToInProgress(roadmapPath, slice.id);
      writeHandoffStatus(root, { state: "blocked", milestone: activeMilestoneId, slice: slice.id, reason: lastSymptom || "retries exhausted", branch });
      return finalize({ outcome: "blocked", milestone: activeMilestoneId, slice: slice.id, reason: oneLine(lastSymptom || "retries exhausted"), spent, runs });
    }

    if (shouldCommitSlices && isRepo) {
      try {
        const committed = commitSlice(root, { sliceId: slice.id, goal: slice.goal, excludePaths: wtInfo?.copiedFiles ?? [] });
        if (committed.committed && runs.length) runs[runs.length - 1].commit = committed.hash;
      } catch (e) {
        const reason = `Slice ${slice.id} passed verification, but git commit failed: ${e.message}`;
        writeHandoffStatus(root, { state: "blocked", milestone: activeMilestoneId, slice: slice.id, reason, branch });
        return finalize({ outcome: "blocked", milestone: activeMilestoneId, slice: slice.id, reason: oneLine(reason), spent, runs });
      }
    }
    if (runs.length) runs[runs.length - 1].passed = true;

    slicesCompleted++;
  }

  return finalize({ outcome: "max_slices_reached", milestone: activeMilestoneId, slicesCompleted, spent, runs });
}

async function runCli() {
  const text = { type: "string" };
  const flag = { type: "boolean" };
  const { values: v } = parseArgs({ options: {
    dir: { ...text, default: "." }, milestone: text,
    "max-slices": { ...text, default: "5" }, "max-retries": { ...text, default: "2" },
    "max-usd": { ...text, default: "10" }, "slice-max-usd": { ...text, default: "3" },
    runner: { ...text, default: "claude" }, fallback: { ...text, default: "none" },
    "reviewer-runner": { ...text, default: "same" },
    model: { ...text, default: "sonnet" }, "reviewer-model": { ...text, default: "opus" },
    "codex-model": text,
    "permission-mode": { ...text, default: "acceptEdits" },
    worktree: flag, "worktree-branch": text, "commit-slices": flag, "rollback-on-fail": flag,
    "allow-dirty": flag, "dry-run": flag, json: flag,
  } });

  const makeAdapter = (name) => name === "codex"
    ? createCodexAdapter({ model: v["codex-model"] ?? null, reviewerModel: v["codex-model"] ?? null })
    : createClaudeAdapter({ model: v.model, reviewerModel: v["reviewer-model"], permissionMode: v["permission-mode"] });
  if (!["claude", "codex"].includes(v.runner)) throw new Error(`--runner must be claude or codex, got "${v.runner}"`);
  if (!["none", "claude", "codex"].includes(v.fallback)) throw new Error(`--fallback must be none, claude, or codex, got "${v.fallback}"`);
  if (!["same", "claude", "codex"].includes(v["reviewer-runner"])) throw new Error(`--reviewer-runner must be same, claude, or codex, got "${v["reviewer-runner"]}"`);

  const primary = makeAdapter(v.runner);
  const fallback = v.fallback === "none" || v.fallback === v.runner ? null : makeAdapter(v.fallback);
  const reviewerPrimary = (v["reviewer-runner"] === "same" || v["reviewer-runner"] === v.runner) ? primary : makeAdapter(v["reviewer-runner"]);
  const runner = (fallback || reviewerPrimary !== primary)
    ? createFailoverAdapter({ primary, fallback, reviewerPrimary })
    : primary;

  const result = await runFactoryLoop({
    dir: v.dir,
    milestone: v.milestone ?? null,
    maxSlices: Number(v["max-slices"]),
    maxRetries: Number(v["max-retries"]),
    maxUsd: Number(v["max-usd"]),
    sliceMaxUsd: Number(v["slice-max-usd"]),
    allowDirty: Boolean(v["allow-dirty"]),
    dryRun: Boolean(v["dry-run"]),
    worktree: Boolean(v.worktree),
    worktreeBranch: v["worktree-branch"] ?? null,
    commitSlices: v["commit-slices"] ? true : null,
    rollbackOnFail: Boolean(v["rollback-on-fail"]),
    runner,
  });

  if (v.json) {
    print(result);
  } else {
    process.stdout.write(`bieber-forge factory-loop: ${result.outcome} (spent $${result.spent.toFixed(2)}, runs: ${result.runs.length})\n`);
    if (result.worktreeBranch) {
      process.stdout.write(`Worktree: ${result.worktreeDir} (branch: ${result.worktreeBranch})\n`);
      process.stdout.write(`Inspect: git diff HEAD..${result.worktreeBranch}  |  Cleanup: git worktree remove --force "${result.worktreeDir}"\n`);
    }
    if (result.outcome === "blocked" && result.reason) process.stdout.write(`Blocker: ${result.reason}\n`);
    if (result.outcome === "milestone_demo" && result.demoSummary) process.stdout.write(`PO Demo (${result.milestone}): ${result.demoSummary}\n`);
  }
  if (result.outcome === "blocked" || result.outcome === "budget_reached") process.exitCode = 3;
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  runCli().catch((e) => { process.stderr.write(`bieber-forge: ${e.message}\n`); process.exit(1); });
}
