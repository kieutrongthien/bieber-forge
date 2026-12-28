// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Claude-first fresh-context Ralph Loop orchestrator (1 Slice = 1 fresh claude -p session).
// Reads an approved roadmap.md, executes slices one at a time with deterministic backpressure
// (project check + blind forge-holdout.mjs + 1 independent reviewer pass for large slices),
// enforces hard cost/retry/Red-Zone safety rails, and halts cleanly at the PO Milestone Demo Gate.
//
//   node scripts/factory-loop.mjs --dir <project> [--milestone M1] [--max-slices 5]
//        [--max-retries 2] [--max-usd 10] [--slice-max-usd 3] [--model sonnet]
//        [--reviewer-model opus] [--allow-dirty] [--dry-run] [--json]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { exists, forgeConfig, git, print, readText } from "./lib.mjs";
import { nextSlice, parseRoadmap } from "./roadmap-lib.mjs";

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WINDOWS = process.platform === "win32";

function runCheck(dir, checkConfig, env = {}) {
  if (!checkConfig || checkConfig === false || !checkConfig.command) return { ok: true, output: "" };
  const cmd = (WINDOWS && checkConfig.windows) || checkConfig.command;
  const r = spawnSync(cmd, { cwd: dir, encoding: "utf8", shell: true, windowsHide: true, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", ...env }, maxBuffer: 1 << 26 });
  if (r.status === 0) return { ok: true, output: "" };
  const tail = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim().slice(-2000);
  return { ok: false, output: `Project check failed (${cmd}):\n${tail}` };
}

function runBlindHoldout(dir, flag, value, env = {}) {
  const script = path.join(dir, ".claude", "hooks", "forge-holdout.mjs");
  if (!fs.existsSync(script)) return { ok: true, symptoms: [] };
  const r = spawnSync("node", [script, flag, value, "--json"], { cwd: dir, encoding: "utf8", windowsHide: true, env: { ...process.env, ...env } });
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
  return { state, body };
}

function writeHandoffStatus(dir, { state, milestone, slice, reason, branch }) {
  const file = path.join(dir, ".claude", "HANDOFF.md");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const now = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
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
      : `- Resolve blocker: ${reason || "see loop run log"}`,
    "",
    "## Open PO Questions / Blockers",
    "",
    `- ${state === "milestone_demo" ? "PO sign-off for Milestone Demo" : (reason || "none")}`,
    "",
  ];
  fs.writeFileSync(file, lines.join("\n"));
}

function writeRunLog(dir, payload) {
  const gitDir = git(dir, "rev-parse", "--git-dir");
  const logDir = gitDir ? path.resolve(dir, gitDir, "forge", "loop-runs") : path.join(os.tmpdir(), "forge-loop-runs");
  fs.mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(logDir, `${stamp}.json`);
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`);
  return file;
}

function buildSlicePrompt({ milestone, slice, roadmapRel, retryNote }) {
  const parts = [
    `Execute Slice ${slice.id} (${slice.goal}) in Milestone ${milestone.id} from ${roadmapRel}.`,
    `Requirements: ${slice.reqs.length ? slice.reqs.join(", ") : "see roadmap"}.`,
    `PO Demo Criteria: ${slice.demoCriteria || "see roadmap"}.`,
    "Follow AGENTS.md, .claude/HANDOFF.md, and bieber-forge:work (fresh-context Ralph Loop iteration: complete ONLY this one slice, keep checks green, update roadmap status to done, update .claude/HANDOFF.md, and stop).",
    "If you hit an [OPEN] product ambiguity or a Red Zone requiring PO approval, set State: blocked in .claude/HANDOFF.md with the exact PO question and stop immediately.",
  ];
  if (retryNote) parts.push(`Previous attempt failed verification:\n${retryNote}\nFix the root cause without weakening tests.`);
  return parts.join("\n\n");
}

/** Claude Code CLI RunnerAdapter (v0.5 primary runtime; interface ready for v0.6 adapters). */
export function createClaudeAdapter({ model = "sonnet", reviewerModel = "opus", pluginDir = PLUGIN_ROOT } = {}) {
  const invoke = (cwd, prompt, targetModel, maxUsd) => {
    const started = Date.now();
    const bin = process.env.CLAUDE_BIN || "claude";
    const args = [
      "-p", prompt,
      "--output-format", "json",
      "--model", targetModel,
      "--max-budget-usd", String(maxUsd),
      "--plugin-dir", pluginDir,
    ];
    const r = spawnSync(bin, args, { cwd, encoding: "utf8", maxBuffer: 1 << 27 });
    const seconds = (Date.now() - started) / 1000;
    if (r.error || r.status !== 0) {
      return { usd: 0, seconds, text: "", error: (r.error?.message || r.stderr || r.stdout || "claude failed").slice(0, 400) };
    }
    try {
      const parsed = JSON.parse(r.stdout);
      return {
        usd: parsed.total_cost_usd ?? 0,
        seconds,
        text: String(parsed.result ?? ""),
        error: parsed.is_error ? String(parsed.result) : null,
      };
    } catch (e) {
      return { usd: 0, seconds, text: "", error: `invalid claude JSON output: ${e.message}` };
    }
  };

  return {
    runSlice: ({ dir, prompt, maxUsd }) => invoke(dir, prompt, model, maxUsd),
    runReviewer: ({ dir, slice, baseCommit, maxUsd }) => {
      const prompt = `Review finished Slice ${slice.id} (${slice.goal}) independently against ${baseCommit || "HEAD~1"} using bieber-forge:reviewer criteria. Do not modify files. End with one line: "ready" or "not ready: <findings>".`;
      const res = invoke(dir, prompt, reviewerModel, maxUsd);
      if (res.error) return { ready: false, findings: res.error, usd: res.usd, seconds: res.seconds, error: res.error };
      const lastLine = res.text.trim().split(/\r?\n/).at(-1) ?? "";
      const ready = /^\s*ready\b/i.test(lastLine) && !/not\s+ready/i.test(lastLine);
      return { ready, findings: ready ? "" : res.text.slice(-2000), usd: res.usd, seconds: res.seconds, error: null };
    },
  };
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
  env = {},
  runner,
} = {}) {
  const root = path.resolve(dir || ".");
  const { mode, config } = forgeConfig(root);
  const docRoot = mode === "personal" ? ".claude" : "docs";
  const roadmapRel = `${docRoot}/roadmap.md`;
  const roadmapPath = path.join(root, roadmapRel);
  if (!exists(root, roadmapRel)) throw new Error(`No roadmap found at ${roadmapRel}. Run /bieber-forge:design first.`);

  const initialRoadmap = parseRoadmap(readText(roadmapPath));
  if (initialRoadmap.status !== "approved") {
    throw new Error(`${roadmapRel} has Status: ${initialRoadmap.status}. PO approval ("Status: approved") is required before running factory-loop.`);
  }

  const isRepo = git(root, "rev-parse", "--git-dir") !== null;
  const branch = isRepo ? (git(root, "branch", "--show-current") || "detached") : "no-git";
  if (isRepo && !allowDirty && !dryRun) {
    const dirty = git(root, "status", "--porcelain", "-z", "-uall", "--", ".");
    if (dirty) throw new Error("Working tree has uncommitted changes. Commit or stash them, or pass --allow-dirty.");
  }

  if (dryRun) {
    const targetList = milestone
      ? initialRoadmap.milestones.filter((m) => m.id.toLowerCase() === milestone.toLowerCase())
      : initialRoadmap.milestones;
    const planned = targetList.flatMap((m) => m.slices.filter((s) => s.status === "in_progress" || s.status === "todo").map((s) => s.id)).slice(0, maxSlices);
    return { outcome: "dry_run", milestone, planned, spent: 0, runs: [] };
  }

  const adapter = runner || createClaudeAdapter();
  const runs = [];
  let spent = 0;
  let slicesCompleted = 0;
  let activeMilestoneId = milestone;

  while (slicesCompleted < maxSlices) {
    const roadmap = parseRoadmap(readText(roadmapPath));
    const pick = nextSlice(roadmap, activeMilestoneId);
    if (!pick) {
      const mId = activeMilestoneId || roadmap.milestones[0]?.id || "M1";
      if (config.holdout !== false) {
        const mHoldout = runBlindHoldout(root, "--milestone", mId, env);
        if (!mHoldout.ok) {
          const reason = `Milestone ${mId} holdout failed: ${mHoldout.symptoms.join("; ")}`;
          writeHandoffStatus(root, { state: "blocked", milestone: mId, slice: "milestone", reason, branch });
          const payload = { outcome: "blocked", milestone: mId, reason, spent, runs };
          payload.logFile = writeRunLog(root, payload);
          return payload;
        }
      }
      writeHandoffStatus(root, { state: "milestone_demo", milestone: mId, slice: "complete", branch });
      const payload = { outcome: "milestone_demo", milestone: mId, spent, runs };
      payload.logFile = writeRunLog(root, payload);
      return payload;
    }

    activeMilestoneId = pick.milestone.id;
    const slice = pick.slice;
    const remaining = maxUsd - spent;
    if (remaining <= 0 || remaining < Math.min(sliceMaxUsd, 0.25)) {
      const payload = { outcome: "budget_reached", milestone: activeMilestoneId, nextSlice: slice.id, spent, runs };
      payload.logFile = writeRunLog(root, payload);
      return payload;
    }

    const baseCommit = isRepo ? git(root, "rev-parse", "HEAD") : null;
    let lastSymptom = "";
    let reviewed = false;
    let sliceOk = false;

    for (let attempt = 1; attempt <= 1 + maxRetries; attempt++) {
      if (spent >= maxUsd) {
        const payload = { outcome: "budget_reached", milestone: activeMilestoneId, nextSlice: slice.id, spent, runs };
        payload.logFile = writeRunLog(root, payload);
        return payload;
      }

      const prompt = buildSlicePrompt({ milestone: pick.milestone, slice, roadmapRel, retryNote: lastSymptom });
      const attemptBudget = Math.min(sliceMaxUsd, Math.max(0.1, maxUsd - spent));
      const res = await adapter.runSlice({ dir: root, milestone: pick.milestone, slice, prompt, maxUsd: attemptBudget, attempt });
      spent += res?.usd ?? 0;
      const record = { milestone: activeMilestoneId, slice: slice.id, attempt, usd: res?.usd ?? 0, seconds: res?.seconds ?? 0, error: res?.error ?? null };
      runs.push(record);

      if (res?.error) {
        lastSymptom = `Session error: ${res.error}`;
        continue;
      }

      const handoff = readHandoffState(root);
      if (handoff.state === "blocked") {
        const payload = { outcome: "blocked", milestone: activeMilestoneId, slice: slice.id, reason: "Slice declared State: blocked in .claude/HANDOFF.md", spent, runs };
        payload.logFile = writeRunLog(root, payload);
        return payload;
      }

      const chk = runCheck(root, config.check, env);
      if (!chk.ok) {
        record.checkPassed = false;
        lastSymptom = chk.output;
        continue;
      }
      record.checkPassed = true;

      if (config.holdout !== false) {
        const hold = runBlindHoldout(root, "--slice", slice.id, env);
        if (!hold.ok) {
          record.holdoutPassed = false;
          record.holdoutSymptoms = hold.symptoms;
          lastSymptom = `Hidden PO holdout scenario(s) failed:\n- ${hold.symptoms.join("\n- ")}`;
          continue;
        }
        record.holdoutPassed = true;
      }

      const updated = parseRoadmap(readText(roadmapPath));
      const stillOpen = nextSlice(updated, activeMilestoneId)?.slice?.id === slice.id;
      if (stillOpen) {
        lastSymptom = `Checks passed, but ${roadmapRel} still does not mark Slice ${slice.id} as done.`;
        continue;
      }

      if (slice.risk === "large" && !reviewed && typeof adapter.runReviewer === "function") {
        reviewed = true;
        const revBudget = Math.min(sliceMaxUsd, Math.max(0.1, maxUsd - spent));
        const rev = await adapter.runReviewer({ dir: root, milestone: pick.milestone, slice, baseCommit, maxUsd: revBudget });
        spent += rev?.usd ?? 0;
        record.reviewReady = Boolean(rev?.ready);
        if (!rev?.ready) {
          lastSymptom = `Independent reviewer reported not ready:\n${rev?.findings || "unresolved findings"}`;
          continue;
        }
      }

      sliceOk = true;
      break;
    }

    if (!sliceOk) {
      writeHandoffStatus(root, { state: "blocked", milestone: activeMilestoneId, slice: slice.id, reason: lastSymptom || "retries exhausted", branch });
      const payload = { outcome: "blocked", milestone: activeMilestoneId, slice: slice.id, reason: lastSymptom || "retries exhausted", spent, runs };
      payload.logFile = writeRunLog(root, payload);
      return payload;
    }

    slicesCompleted++;
  }

  const payload = { outcome: "max_slices_reached", milestone: activeMilestoneId, slicesCompleted, spent, runs };
  payload.logFile = writeRunLog(root, payload);
  return payload;
}

async function runCli() {
  const text = { type: "string" };
  const flag = { type: "boolean" };
  const { values: v } = parseArgs({ options: {
    dir: { ...text, default: "." }, milestone: text,
    "max-slices": { ...text, default: "5" }, "max-retries": { ...text, default: "2" },
    "max-usd": { ...text, default: "10" }, "slice-max-usd": { ...text, default: "3" },
    model: { ...text, default: "sonnet" }, "reviewer-model": { ...text, default: "opus" },
    "allow-dirty": flag, "dry-run": flag, json: flag,
  } });

  const runner = createClaudeAdapter({ model: v.model, reviewerModel: v["reviewer-model"] });
  const result = await runFactoryLoop({
    dir: v.dir,
    milestone: v.milestone ?? null,
    maxSlices: Number(v["max-slices"]),
    maxRetries: Number(v["max-retries"]),
    maxUsd: Number(v["max-usd"]),
    sliceMaxUsd: Number(v["slice-max-usd"]),
    allowDirty: Boolean(v["allow-dirty"]),
    dryRun: Boolean(v["dry-run"]),
    runner,
  });

  if (v.json) print(result);
  else process.stdout.write(`bieber-forge factory-loop: ${result.outcome} (spent $${result.spent.toFixed(2)}, runs: ${result.runs.length})\n`);
  if (result.outcome === "blocked" || result.outcome === "budget_reached") process.exitCode = 3;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((e) => { process.stderr.write(`bieber-forge: ${e.message}\n`); process.exit(1); });
}
