// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Multi-runtime fresh-context Ralph Loop orchestrator (1 Slice = 1 fresh session).
// Reads an approved roadmap.md, executes slices serially or in parallel DAG waves with
// deterministic backpressure (project check + test integrity + architecture fitness +
// UI craft gate + blind PO holdouts + 1 independent reviewer pass for large slices),
// enforces hard cost/retry/Red-Zone safety rails, and halts cleanly at the PO Milestone Demo Gate.
//
//   node scripts/factory-loop.mjs --dir <project> [--milestone M1] [--max-slices 5]
//        [--max-retries 2] [--max-usd 10] [--slice-max-usd <3, or max-usd / parallel>] [--max-tokens <N>] [--parallel 1] [--mutate]
//        [--runner claude|codex|gemini] [--fallback none|codex,gemini] [--reviewer-runner same|claude|codex|gemini]
//        [--model sonnet] [--model-small haiku] [--model-large opus] [--escalate-model opus]
//        [--reviewer-model opus] [--codex-model <name>] [--gemini-model <name>]
//        [--no-context-map] [--allow-no-check] [--allow-meta-edits] [--permission-mode acceptEdits]
//        [--allow-tool "Bash(node src/cli.js *)"] (repeatable; Claude Code workers only)
//        [--worktree] [--worktree-branch <name>] [--commit-slices] [--rollback-on-fail]
//        [--allow-dirty] [--dry-run] [--json]
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { checkPathLeaseCompliance, computeDryRunWaves, pickReadyBatch, validateRoadmapDag } from "./dag-lib.mjs";
import { buildRepoMap } from "./forge-map.mjs";
import { exists, forgeConfig, git, print, readText } from "./lib.mjs";
import { markSliceStatus, nextSlice, parseRoadmap } from "./roadmap-lib.mjs";
import {
  createClaudeAdapter,
  createCodexAdapter,
  createFailoverAdapter,
  createGeminiAdapter,
  isBudgetError,
  isUsageLimitError,
  parseClaudeResult,
  pickWindowsBin,
} from "./runner-adapters.mjs";
import { buildTraceMatrix } from "./trace-matrix.mjs";
import {
  changedFilesBetween,
  cherryPickCommit,
  commitSlice,
  copyPersonalSetupToWorktree,
  createLoopWorktree,
  createWorkerWorktree,
  removeLoopWorktree,
  rollbackToCommit,
} from "./worktree-lib.mjs";

export { createClaudeAdapter, createCodexAdapter, createFailoverAdapter, createGeminiAdapter, parseClaudeResult };
export const pickWindowsClaudeBin = (lines, fallback = "claude") => pickWindowsBin(lines, fallback);

/** Selects the primary-runtime model tier for a slice attempt (with optional retry escalation). */
export function selectSliceModel(slice, attempt, { modelSmall = null, model = null, modelLarge = null, escalateModel = null } = {}) {
  const baseModel = slice?.risk === "small" && modelSmall
    ? modelSmall
    : slice?.risk === "large" && modelLarge
      ? modelLarge
      : (model ?? null);
  if (attempt >= 2 && escalateModel) {
    return { model: escalateModel, escalated: escalateModel !== baseModel };
  }
  return { model: baseModel, escalated: false };
}

function buildWorkerContextMap(dir, slice, enabled) {
  if (enabled === false) return "";
  try {
    const map = buildRepoMap(dir, { paths: slice?.paths ?? [], depth: 1, maxTokens: 900 });
    if (!map.markdown) return "";
    if (!slice?.paths?.length && map.filesScanned < 5) return "";
    return map.markdown;
  } catch {
    return "";
  }
}

function buildReviewerContextMap(dir, baseCommit, enabled) {
  if (enabled === false) return "";
  try {
    const changed = baseCommit ? changedFilesBetween(dir, baseCommit, null) : [];
    const map = buildRepoMap(dir, { files: changed, depth: 1, maxTokens: 900 });
    return map.markdown || "";
  } catch {
    return "";
  }
}

function generateMilestoneDemo(root, milestoneId, currentRun = null) {
  try {
    const trace = buildTraceMatrix(root, { milestone: milestoneId, write: true, currentRun });
    return {
      ...(trace.bundlePath ? { demoBundle: trace.bundlePath } : {}),
      ...(trace.latestBundlePath ? { latestDemoBundle: trace.latestBundlePath } : {}),
      reqCoverage: trace.summary,
    };
  } catch {
    return {};
  }
}

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WINDOWS = process.platform === "win32";
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const sumTokens = (t) => (Number(t?.input) || 0) + (Number(t?.output) || 0);

const FIXED_HARNESS_FILES = [
  ".claude/forge.json",
  ".claude/forge.local.json",
  ".claude/settings.json",
  ".claude/settings.local.json",
];
const PKG_MGR_BUILTINS = new Set(["install", "i", "add", "remove", "rm", "exec", "dlx", "x", "ci", "audit", "list", "ls", "outdated", "update", "up", "publish", "pack", "init", "create", "run", "test", "t"]);

function resolveCheckCommand(checkConfig) {
  if (!checkConfig || checkConfig === false) return "";
  const win = typeof checkConfig.windows === "string" ? checkConfig.windows.trim() : "";
  const base = typeof checkConfig.command === "string" ? checkConfig.command.trim() : "";
  return (WINDOWS && win) ? win : base;
}

function hashFsEntry(fullPath) {
  try {
    const st = fs.lstatSync(fullPath);
    if (st.isDirectory()) return "dir";
    if (st.isSymbolicLink()) return `link:${fs.readlinkSync(fullPath)}`;
    if (!st.isFile()) return `other:${st.mode}`;
    return `file:${crypto.createHash("sha256").update(fs.readFileSync(fullPath)).digest("hex")}`;
  } catch {
    return "missing";
  }
}

function listHarnessHookFiles(dir) {
  const hooksRoot = path.join(dir, ".claude", "hooks");
  if (!fs.existsSync(hooksRoot)) return [];
  const out = [];
  const walk = (abs, prefix) => {
    let entries;
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const rel = `${prefix}/${e.name}`;
      const full = path.join(abs, e.name);
      if (e.isDirectory()) walk(full, rel);
      else out.push(rel);
    }
  };
  walk(hooksRoot, ".claude/hooks");
  return out.sort();
}

function parsePackageCallsFromCmd(cmdText) {
  const calls = []; // { pkgRel, scriptName }
  if (typeof cmdText !== "string" || !cmdText.trim()) return calls;
  const re = /\b(npm|pnpm|yarn|bun)\b([^;&|\r\n]*)/g;
  for (const m of cmdText.matchAll(re)) {
    const mgr = m[1];
    const tokens = m[2].trim().split(/\s+/).filter(Boolean);
    let prefixDir = "";
    let i = 0;
    while (i < tokens.length) {
      const tok = tokens[i];
      if ((tok === "--prefix" || tok === "-C" || tok === "--cwd") && tokens[i + 1]) {
        prefixDir = tokens[i + 1].replace(/^["']|["']$/g, "");
        i += 2;
        continue;
      }
      if (/^(?:--prefix|--cwd)=/.test(tok)) {
        prefixDir = tok.slice(tok.indexOf("=") + 1).replace(/^["']|["']$/g, "");
        i++;
        continue;
      }
      if (tok === "--filter" || tok === "-F" || tok === "--workspace" || tok === "-w") {
        i += tokens[i + 1] ? 2 : 1;
        continue;
      }
      if (tok.startsWith("-")) { i++; continue; }
      break;
    }
    const sub = tokens[i];
    if (!sub) continue;
    const pkgRel = prefixDir ? path.posix.normalize(`${prefixDir.replace(/\\/g, "/")}/package.json`) : "package.json";
    if (sub === "test" || sub === "t") {
      calls.push({ pkgRel, scriptName: "test" });
    } else if (sub === "run" && tokens[i + 1] && !tokens[i + 1].startsWith("-")) {
      calls.push({ pkgRel, scriptName: tokens[i + 1] });
    } else if ((mgr === "pnpm" || mgr === "yarn" || mgr === "bun") && !PKG_MGR_BUILTINS.has(sub) && /^[A-Za-z0-9:._-]+$/.test(sub)) {
      calls.push({ pkgRel, scriptName: sub });
    }
  }
  return calls;
}

function extractLocalScriptPaths(dir, cmdText) {
  const found = [];
  if (typeof cmdText !== "string" || !cmdText.trim()) return found;
  const absRoot = real(path.resolve(dir));
  const patterns = [
    /\b(?:node|bash|sh|zsh|python|python3|pwsh|powershell(?:\.exe)?)\s+(?:-[A-Za-z0-9_-]+\s+)*["']?(\.?\.?\/?[A-Za-z0-9_./-]+\.(?:mjs|cjs|js|ts|sh|py|ps1|cmd|bat))["']?/gi,
    /(?:^|[;&|\s])["']?(\.\/[A-Za-z0-9_./-]+)["']?/g,
  ];
  for (const re of patterns) {
    for (const m of cmdText.matchAll(re)) {
      const raw = m[1];
      if (!raw || /^node_modules\//i.test(raw)) continue;
      const full = path.resolve(absRoot, raw);
      const rel = path.relative(absRoot, full).replace(/\\/g, "/");
      if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || /(?:^|\/)node_modules\//i.test(rel)) continue;
      try {
        if (fs.lstatSync(full).isFile()) found.push(rel);
      } catch { /* ignore non-existent */ }
    }
  }
  return found;
}

/** Snapshots harness files and referenced check scripts directly from disk (immune to .gitignore / .git/info/exclude). */
function snapshotHarnessState(dir, checkConfig) {
  const harnessFiles = new Map();
  for (const rel of [...FIXED_HARNESS_FILES, ...listHarnessHookFiles(dir)]) {
    harnessFiles.set(rel, hashFsEntry(path.join(dir, rel)));
  }

  const pkgScriptsByFile = new Map(); // pkgRel -> Set<scriptName>
  const directScriptHashes = new Map();
  const cmdTexts = [checkConfig?.command, checkConfig?.windows].filter((s) => typeof s === "string" && s.trim());

  for (const cmd of cmdTexts) {
    for (const { pkgRel, scriptName } of parsePackageCallsFromCmd(cmd)) {
      if (!pkgScriptsByFile.has(pkgRel)) pkgScriptsByFile.set(pkgRel, new Set());
      pkgScriptsByFile.get(pkgRel).add(scriptName);
    }
    for (const rel of extractLocalScriptPaths(dir, cmd)) {
      if (!directScriptHashes.has(rel)) directScriptHashes.set(rel, hashFsEntry(path.join(dir, rel)));
    }
  }

  // Expand transitive package.json scripts (e.g. "check": "npm test && npm run validate") plus pre/post hooks.
  const pkgSnapshots = [];
  for (const [pkgRel, seedNames] of pkgScriptsByFile.entries()) {
    const raw = readText(path.join(dir, pkgRel));
    if (!raw) continue;
    let pkg;
    try { pkg = JSON.parse(raw.replace(/^\uFEFF/, "")); } catch { continue; }
    if (!pkg?.scripts || typeof pkg.scripts !== "object") continue;

    const queue = [...seedNames];
    const visited = new Set();
    const captured = new Map();
    while (queue.length) {
      const name = queue.shift();
      if (!name || visited.has(name)) continue;
      visited.add(name);
      const val = pkg.scripts[name];
      if (typeof val !== "string") continue;
      captured.set(name, val);
      for (const hookName of [`pre${name}`, `post${name}`]) {
        if (typeof pkg.scripts[hookName] === "string" && !visited.has(hookName)) queue.push(hookName);
      }
      for (const nested of parsePackageCallsFromCmd(val)) {
        if (nested.pkgRel === pkgRel && !visited.has(nested.scriptName)) queue.push(nested.scriptName);
      }
      const pkgDir = path.posix.dirname(pkgRel);
      const scriptBaseDir = pkgDir === "." ? dir : path.join(dir, pkgDir);
      for (const rel of extractLocalScriptPaths(scriptBaseDir, val)) {
        const fullRel = pkgDir === "." ? rel : path.posix.normalize(`${pkgDir}/${rel}`);
        if (!directScriptHashes.has(fullRel)) directScriptHashes.set(fullRel, hashFsEntry(path.join(dir, fullRel)));
      }
    }
    if (captured.size) pkgSnapshots.push({ pkgRel, scripts: captured });
  }

  return { harnessFiles, pkgSnapshots, directScriptHashes };
}

/** Verifies pre-session filesystem snapshot so neither gitignored files nor slice.paths wildcards can disable gates. */
function verifyHarnessSnapshot(dir, snapshot, { allowMetaEdits = false } = {}) {
  if (allowMetaEdits || !snapshot) return { ok: true, violations: [] };
  const violations = [];

  const allHarnessPaths = new Set([...snapshot.harnessFiles.keys(), ...listHarnessHookFiles(dir)]);
  for (const rel of allHarnessPaths) {
    const before = snapshot.harnessFiles.get(rel) ?? "missing";
    const after = hashFsEntry(path.join(dir, rel));
    if (after !== before) {
      violations.push(`[harness-tampered] Slice modified protected harness file "${rel}" without --allow-meta-edits`);
    }
  }

  for (const { pkgRel, scripts } of snapshot.pkgSnapshots) {
    const raw = readText(path.join(dir, pkgRel));
    if (!raw) {
      violations.push(`[check-command-tampered] Slice removed ${pkgRel} while check command depends on it`);
      continue;
    }
    let curPkg;
    try { curPkg = JSON.parse(raw.replace(/^\uFEFF/, "")); } catch {
      violations.push(`[check-command-tampered] Slice corrupted ${pkgRel} while check command depends on it`);
      continue;
    }
    for (const [name, prevVal] of scripts.entries()) {
      if (curPkg?.scripts?.[name] !== prevVal) {
        violations.push(`[check-command-tampered] Slice altered ${pkgRel} scripts.${name} (used by check command)`);
      }
    }
  }

  for (const [rel, prevHash] of snapshot.directScriptHashes.entries()) {
    const after = hashFsEntry(path.join(dir, rel));
    if (after !== prevHash) {
      violations.push(`[check-command-tampered] Slice modified check script "${rel}" without --allow-meta-edits`);
    }
  }

  return { ok: violations.length === 0, violations };
}

async function runCheck(dir, checkConfig, env = {}, signal = null) {
  const cmd = resolveCheckCommand(checkConfig);
  if (!cmd) return { ok: true, status: "not_run", output: "" };
  if (signal?.aborted) return { ok: false, status: "aborted", aborted: true, output: "aborted" };
  const limit = Math.max(5, Number(checkConfig.timeoutSeconds) || 600);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-loop-check-"));
  const files = ["out", "err"].map((n) => path.join(tmpDir, n));
  const handles = files.map((f) => fs.openSync(f, "w"));
  const childEnv = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CLAUDE_PROJECT_DIR: dir, ...env };
  delete childEnv.NODE_TEST_CONTEXT;
  const child = spawn(cmd, {
    cwd: dir,
    shell: true,
    stdio: ["ignore", ...handles],
    detached: !WINDOWS,
    windowsHide: true,
    env: childEnv,
  });
  const kill = (sig) => {
    if (!child.pid) return;
    if (WINDOWS) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    else try { process.kill(-child.pid, sig); } catch { /* gone */ }
  };
  const onAbort = () => kill("SIGKILL");
  if (signal) signal.addEventListener("abort", onAbort, { once: true });
  try {
    const exit = new Promise((resolve) => { child.on("error", () => resolve(127)); child.on("exit", (c) => resolve(c ?? 1)); });
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve("late"), limit * 1000); });
    const code = await Promise.race([exit, late]);
    clearTimeout(timer);
    if (signal?.aborted) return { ok: false, status: "aborted", aborted: true, output: "aborted" };
    if (code === "late") {
      kill("SIGTERM");
      await Promise.race([exit, new Promise((r) => setTimeout(r, 2000))]);
      kill("SIGKILL");
      return { ok: false, status: "failed", output: `Project check timed out after ${limit}s (${cmd})` };
    }
    if (code === 0) return { ok: true, status: "passed", output: "" };
    const tail = files.map((f) => { try { return fs.readFileSync(f, "utf8").slice(-2000).trim(); } catch { return ""; } }).filter(Boolean).join("\n").slice(-2000);
    return { ok: false, status: "failed", output: `Project check failed (${cmd}):\n${tail}` };
  } finally {
    if (signal) signal.removeEventListener("abort", onAbort);
    for (const h of handles) { try { fs.closeSync(h); } catch { /* closed */ } }
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* best-effort */ }
  }
}

function runNodeScriptAsync(script, args, { cwd, env, signal = null }) {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve({ status: 1, stdout: "", stderr: "aborted", aborted: true }); return; }
    const childEnv = { ...process.env, ...env };
    delete childEnv.NODE_TEST_CONTEXT;
    const child = spawn(process.execPath, [script, ...args], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      detached: !WINDOWS,
      windowsHide: true,
      env: childEnv,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve(res);
    };
    const onAbort = () => {
      if (child.pid) {
        if (WINDOWS) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
        else try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ }
      }
      finish({ status: 1, stdout, stderr: "aborted", aborted: true });
    };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (c) => { stdout += c.toString("utf8"); });
    child.stderr.on("data", (c) => { stderr += c.toString("utf8"); });
    child.on("error", (e) => finish({ status: 1, stdout, stderr: e.message }));
    child.on("close", (code) => finish({ status: code ?? 1, stdout, stderr }));
  });
}

/** Always executes gate scripts from the trusted plugin installation, never from the agent-writable worktree. */
function resolveHookScript(_dir, name) {
  return { script: path.join(PLUGIN_ROOT, "templates", "hooks", name), isLocal: false };
}

async function runTestIntegrityCheck(dir, { baseCommit, testIntegrityConfig, mutate = false, projectDir, env = {}, signal = null }) {
  if (testIntegrityConfig === false || !baseCommit) return { ok: true, violations: [] };
  const { script } = resolveHookScript(dir, "forge-test-integrity.mjs");
  const args = ["--dir", dir, "--base", baseCommit, ...(mutate ? ["--mutate"] : []), "--json"];
  const r = await runNodeScriptAsync(script, args, {
    cwd: dir,
    env: { CLAUDE_PROJECT_DIR: projectDir || dir, ...env },
    signal,
  });
  if (r.aborted) return { ok: false, aborted: true, violations: ["aborted"] };
  let data = null;
  try { data = JSON.parse(r.stdout); } catch { /* handled below */ }
  if (r.status === 0 && (data?.status === "pass" || data?.status === "empty")) return { ok: true, violations: [] };
  if (data?.status === "fail") {
    return { ok: false, violations: (data.violations ?? []).map((v) => `[${v.rule}] ${v.message}`) };
  }
  return { ok: false, violations: [data?.error || "Test integrity check returned invalid or empty output"] };
}

async function runArchCheck(dir, archConfig, projectDir, env = {}, signal = null) {
  if (!archConfig || archConfig === false) return { ok: true, violations: [] };
  const { script } = resolveHookScript(dir, "forge-arch.mjs");
  const args = ["--json", "--dir", dir];
  const r = await runNodeScriptAsync(script, args, {
    cwd: dir,
    env: { CLAUDE_PROJECT_DIR: projectDir || dir, ...env },
    signal,
  });
  if (r.aborted) return { ok: false, aborted: true, violations: ["aborted"] };
  let data = null;
  try { data = JSON.parse(r.stdout); } catch { /* handled below */ }
  if (r.status === 0 && (data?.status === "pass" || data?.status === "empty")) return { ok: true, violations: [] };
  if (data?.status === "fail") {
    return { ok: false, violations: (data.violations ?? []).map((v) => `[${v.rule}] ${v.message}`) };
  }
  return { ok: false, violations: [data?.error || "Architecture fitness check returned invalid or empty output"] };
}

async function runUiCheck(dir, uiConfig, { skipCommand = false, projectDir, env = {}, signal = null } = {}) {
  if (!uiConfig || uiConfig === false) return { ok: true, violations: [] };
  const { script } = resolveHookScript(dir, "forge-ui.mjs");
  const args = ["--json", "--dir", dir, ...(skipCommand ? ["--skip-command"] : [])];
  const r = await runNodeScriptAsync(script, args, {
    cwd: dir,
    env: { CLAUDE_PROJECT_DIR: projectDir || dir, ...env },
    signal,
  });
  if (r.aborted) return { ok: false, aborted: true, violations: ["aborted"] };
  let data = null;
  try { data = JSON.parse(r.stdout); } catch { /* handled below */ }
  const seen = { pages: data?.pages ?? null, warnings: data?.warnings ?? [] };
  if (r.status === 0 && (data?.status === "pass" || data?.status === "empty")) return { ok: true, violations: [], ...seen };
  if (data?.status === "fail") {
    return { ok: false, violations: (data.violations ?? []).map((v) => `[${v.rule}] ${v.message}`), ...seen };
  }
  return { ok: false, violations: [data?.error || "UI craft check returned invalid or empty output"] };
}

async function runBlindHoldout(dir, flag, value, projectDir, env = {}, signal = null) {
  const { script } = resolveHookScript(dir, "forge-holdout.mjs");
  const args = ["--dir", dir, flag, value, "--json"];
  const r = await runNodeScriptAsync(script, args, {
    cwd: dir,
    env: { CLAUDE_PROJECT_DIR: projectDir || dir, ...env },
    signal,
  });
  if (r.aborted) return { ok: false, aborted: true, symptoms: ["aborted"] };
  try {
    const data = JSON.parse(r.stdout);
    if (r.status === 0) return { ok: true, ran: data.status === "pass", symptoms: [] };
    if (data.status === "fail") {
      const symptoms = (data.results ?? []).filter((x) => !x.passed).map((x) => `${x.id}${x.req ? ` (${x.req})` : ""}: ${x.symptom}`);
      return { ok: false, symptoms };
    }
    return { ok: false, symptoms: [data.error || "Holdout runner failed"] };
  } catch {
    return { ok: false, symptoms: ["Holdout runner failed with unreadable output"] };
  }
}

/** Which pages the gate opened, for the reviewer and the demo bundle, and why it opened none. */
function recordPages(record, ui) {
  if (ui.pages?.opened) { record.pagesOpened = ui.pages.opened; record.pageShots = ui.pages.shots; }
  if (ui.warnings?.length) record.uiWarnings = ui.warnings;
}

/** Shared deterministic gate pipeline used by both serial and parallel slice loops. */
async function runSliceGates({
  dir,
  baseCommit,
  harnessSnapshot = null,
  slice,
  config,
  callerRoot,
  mutate = false,
  uiSkipCommand = false,
  allowMetaEdits = false,
  env = {},
  signal = null,
  record,
}) {
  if (signal?.aborted) return { ok: false, aborted: true, symptom: "aborted" };

  const tamper = verifyHarnessSnapshot(dir, harnessSnapshot, { allowMetaEdits });
  if (!tamper.ok) {
    record.tamperPassed = false;
    record.tamperViolations = tamper.violations.slice(0, 15);
    return { ok: false, symptom: `Harness/check tampering detected:\n- ${tamper.violations.slice(0, 15).join("\n- ")}\nGive these files the exact content they had before this slice, and remove the ones it added.` };
  }
  record.tamperPassed = true;

  const chk = await runCheck(dir, config.check, env, signal);
  if (chk.aborted || signal?.aborted) return { ok: false, aborted: true, symptom: "aborted" };
  record.checkStatus = chk.status;
  record.checkPassed = chk.status === "passed" ? true : chk.status === "failed" ? false : null;
  if (!chk.ok) return { ok: false, symptom: chk.output };

  const integrity = await runTestIntegrityCheck(dir, {
    baseCommit,
    testIntegrityConfig: config.testIntegrity,
    mutate,
    projectDir: callerRoot,
    env,
    signal,
  });
  if (integrity.aborted || signal?.aborted) return { ok: false, aborted: true, symptom: "aborted" };
  if (!integrity.ok) {
    record.testIntegrityPassed = false;
    record.testIntegrityViolations = integrity.violations.slice(0, 15);
    return { ok: false, symptom: `Test integrity check failed:\n- ${integrity.violations.slice(0, 15).join("\n- ")}` };
  }
  record.testIntegrityPassed = true;

  if (config.arch && config.arch !== false) {
    const arch = await runArchCheck(dir, config.arch, callerRoot, env, signal);
    if (arch.aborted || signal?.aborted) return { ok: false, aborted: true, symptom: "aborted" };
    if (!arch.ok) {
      record.archPassed = false;
      record.archViolations = arch.violations.slice(0, 15);
      return { ok: false, symptom: `Architecture fitness check failed:\n- ${arch.violations.slice(0, 15).join("\n- ")}` };
    }
    record.archPassed = true;
  }

  if (config.ui && config.ui !== false) {
    const ui = await runUiCheck(dir, config.ui, { skipCommand: uiSkipCommand, projectDir: callerRoot, env, signal });
    if (ui.aborted || signal?.aborted) return { ok: false, aborted: true, symptom: "aborted" };
    recordPages(record, ui);
    if (!ui.ok) {
      record.uiPassed = false;
      record.uiViolations = ui.violations.slice(0, 15);
      return { ok: false, symptom: `UI craft check failed:\n- ${ui.violations.slice(0, 15).join("\n- ")}` };
    }
    record.uiPassed = true;
  }

  if (config.holdout !== false) {
    const hold = await runBlindHoldout(dir, "--slice", slice.id, callerRoot, env, signal);
    if (hold.aborted || signal?.aborted) return { ok: false, aborted: true, symptom: "aborted" };
    if (!hold.ok) {
      record.holdoutPassed = false;
      record.holdoutSymptoms = hold.symptoms;
      return { ok: false, symptom: `Hidden PO holdout scenario(s) failed:\n- ${hold.symptoms.join("\n- ")}` };
    }
    record.holdoutPassed = hold.ran ? true : null; // null: no scenario matched this slice
  }

  return { ok: true, symptom: "" };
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
  const slice = body.match(/^Slice:\s*[`*]*([A-Za-z0-9._-]+)/mi)?.[1] ?? "";
  return { state, body, slice, blockers };
}

/** Cuts a text that people read, and says so. A cut without a mark once hid the end of a review. */
const clip = (text, cap, mark = " ...") => (text.length > cap ? `${text.slice(0, cap - mark.length).trimEnd()}${mark}` : text);

const oneLine = (text, cap = 280) => clip(String(text || "").replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim(), cap);

function writeHandoffStatus(dir, { state, milestone, slice, reason, branch, demoBundle = null, nextStep = null, others = [] }) {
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
    ...(demoBundle ? [`Demo Bundle: ${demoBundle}`] : []),
    "",
    "## Exact Next Step",
    "",
    state === "milestone_demo"
      ? `- Review PO Milestone Demo for ${milestone}${demoBundle ? ` (${demoBundle})` : ""} and approve moving to the next milestone.`
      : nextStep ? `- ${nextStep}` : `- Resolve the blocker, commit or stash uncommitted files (or pass --allow-dirty), and re-run factory-loop (details in .git/forge/loop-runs/).`,
    "",
    "## Open PO Questions / Blockers",
    "",
    `- ${state === "milestone_demo" ? "PO sign-off for Milestone Demo" : summary}`,
    "",
    ...(others.length ? ["## Other Blocked Slices", "", ...others.map((o) => `- ${o.slice}: ${o.reason}`), ""] : []),
  ];
  fs.writeFileSync(file, lines.join("\n"));
}

const LIMIT_REASONS = {
  budget_reached: "The run used up its --max-usd.",
  token_budget_reached: "The run used up its --max-tokens.",
  usage_limit: "The account has no usage left.",
  max_slices_reached: "The run built as many slices as --max-slices allows.",
};

const LOOP_WROTE = /^Updated:.*\(factory-loop\)\s*$/mi;
const writtenByOthers = (body) => Boolean(body?.trim()) && !LOOP_WROTE.test(body) && !/^State:\s*idle\b/mi.test(body);
const milestoneIn = (body) => body?.match(/^Milestone:\s*[`*]*([A-Za-z0-9._-]+)/mi)?.[1]?.toLowerCase();
const forgeDir = (dir, name) => {
  const commonDir = git(dir, "rev-parse", "--git-common-dir") ?? git(dir, "rev-parse", "--git-dir");
  return commonDir ? path.resolve(dir, commonDir, "forge", name) : path.join(os.tmpdir(), `forge-${name}`);
};
const fileStamp = () => `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}-${crypto.randomBytes(2).toString("hex")}`;

/** Saves a handoff that the loop replaces but did not write, and returns the message that says where. */
function backupHandoff(dir, body) {
  const file = path.join(forgeDir(dir, "handoffs"), `${fileStamp()}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return `The loop replaced .claude/HANDOFF.md. The former text was saved to ${file}`;
}

/**
 * Copies the handoff of a loop worktree to the checkout where the user works. A handoff about the milestone of this run
 * is out of date now, so it is replaced after a backup. One about something else stays. Returns a warning or null.
 */
function publishHandoff(callerRoot, root, { worktreeDir, branch, milestone, built }) {
  const from = path.join(root, ".claude", "HANDOFF.md");
  const to = path.join(callerRoot, ".claude", "HANDOFF.md");
  const body = readText(from);
  const mine = readText(to);
  if (!body || body === mine) return null;
  if (writtenByOthers(mine) && (!milestone || milestoneIn(mine) !== String(milestone).toLowerCase())) {
    return `.claude/HANDOFF.md is about something else, so it was kept. The handoff of this run is ${from}`;
  }
  // The mark lets the next run replace this file, also when a session wrote it.
  const marked = LOOP_WROTE.test(body) ? body : `Updated: ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC (factory-loop)\n${body.replace(/^Updated:.*\r?\n/mi, "")}`;
  const located = /^Branch:.*$/mi.test(marked) ? marked.replace(/^Branch:.*$/mi, (l) => `${l}\nWorktree: ${worktreeDir}`) : `Worktree: ${worktreeDir}\n${marked}`;
  const text = built
    ? located.replace(/^## Exact Next Step[ \t]*\r?\n(?:\r?\n)?/mi, (h) => `${h}- First review and merge branch \`${branch}\`. A new run starts from this checkout, so without the merge it builds finished slices again.\n`)
    : located;
  const saved = writtenByOthers(mine) ? backupHandoff(callerRoot, mine) : null;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, text);
  return saved;
}

function writeRunLog(dir, payload) {
  const logDir = forgeDir(dir, "loop-runs");
  fs.mkdirSync(logDir, { recursive: true });
  const file = path.join(logDir, `${fileStamp()}.json`);
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`);
  return file;
}

function findSlice(roadmap, milestoneId, sliceId) {
  const m = roadmap.milestones.find((x) => x.id.toLowerCase() === milestoneId.toLowerCase());
  return m?.slices.find((s) => s.id.toLowerCase() === sliceId.toLowerCase()) ?? null;
}

/** A block that an earlier session wrote would end this one before any gate: only what this session writes counts. */
function clearStaleBlock(dir) {
  const file = path.join(dir, ".claude", "HANDOFF.md");
  const body = readText(file);
  if (body && /^State:\s*blocked/mi.test(body)) fs.writeFileSync(file, body.replace(/^State:\s*blocked.*$/mi, "State: in_progress"));
}

/**
 * What stopped an earlier run on each slice that was not built since. The run logs know it even when the handoff belongs
 * to a person, or when a later run built another slice. `heard` marks the slices whose worker read it.
 */
function lastBlocksOf(dir) {
  const blocks = new Map();
  const { state, slice, blockers } = readHandoffState(dir);
  if (state === "blocked" && slice && blockers) blocks.set(slice.toLowerCase(), blockers.replace(/^- /, ""));
  const common = git(dir, "rev-parse", "--git-common-dir");
  const logDir = common ? path.resolve(dir, common, "forge", "loop-runs") : null;
  const settled = new Set();
  // The names start with the time. A question older than 50 runs is not worth a longer search.
  const names = logDir && exists(logDir) ? fs.readdirSync(logDir).filter((f) => f.endsWith(".json")).sort().reverse().slice(0, 50) : [];
  for (const name of names) {
    let log;
    try { log = JSON.parse(readText(path.join(logDir, name))); } catch { continue; }
    if (!log?.dir || path.relative(log.dir, dir) !== "") continue;
    for (const r of log.runs ?? []) if (r.passed && r.slice) settled.add(r.slice.toLowerCase());
    for (const b of [...(log.outcome === "blocked" ? [log] : []), ...(log.alsoBlocked ?? [])]) {
      const id = b.reason ? b.slice?.toLowerCase() : null;
      if (id && !settled.has(id) && !blocks.has(id)) blocks.set(id, oneLine(b.reason));
    }
  }
  return { get: (sliceId) => blocks.get(sliceId.toLowerCase()) ?? "", heard: (sliceId) => blocks.delete(sliceId.toLowerCase()) };
}

/** The blocker a session states in its last message, for when it may not write .claude/HANDOFF.md. */
const blockedReply = (text) => String(text ?? "").match(/^[\s>*`]*FORGE-BLOCKED:\s*(.+?)[\s*`]*$/m)?.[1] ?? null;

const CUT = " ... (cut here)";

/**
 * What the owner must hear from a session: its FORGE-NOTE lines, or the start of its last message when it wrote none.
 * "FORGE-NOTE: none" means that it has nothing to say, and gives an empty list.
 */
function reportOf(text) {
  const body = String(text ?? "").trim();
  const notes = [...body.matchAll(/^[\s>*`-]*FORGE-NOTE:[\s*]*(.+?)[\s*`]*$/gm)].map((m) => oneLine(m[1], 400));
  if (notes.length) return { notes: notes.filter((n) => !/^(none|nothing)\.?$/i.test(n)) };
  return body ? { lastMessage: clip(body, 1500, CUT) } : {};
}

/** What is in the tree. The roadmap is listed by name because personal mode hides it from git. */
const treeFingerprint = (dir, baseRef, roadmapRel) => [...new Set([...changedFilesBetween(dir, baseRef), roadmapRel])]
  .filter((f) => f !== ".claude/HANDOFF.md")
  .sort()
  .map((f) => `${f} ${git(dir, "hash-object", "--", f) ?? "gone"}`)
  .join("\n");

const NO_CHANGE = "The session changed no file, so another attempt would cost money for nothing. Check its permissions and its last message.";

/** A headless worker has to be allowed to run the check that the loop will judge it by. */
const checkRules = (check) => [...new Set([check?.command, check?.windows].filter(Boolean))].flatMap((c) => [`Bash(${c})`, `PowerShell(${c})`]);

/** AGENTS.md tells every agent to run these gates. The loop runs them again from the plugin's own copy. */
const gateRules = (config) => ["arch", "ui"].filter((g) => config[g]).flatMap((g) => [`Bash(node .claude/hooks/forge-${g}.mjs)`, `PowerShell(node .claude/hooks/forge-${g}.mjs)`]);

const checkCommand = (check) => (process.platform === "win32" && check?.windows) || check?.command;

/** What the gates really ran, for the reviewer: it works read-only and must not fail a slice for proof it cannot produce. */
function gateProof(record, check) {
  return [
    record.checkStatus === "passed" ? `- Project check \`${checkCommand(check)}\`: exit 0.` : "- Project check: not run.",
    ...(record.holdoutPassed === true ? ["- Holdout scenarios of this slice: passed."] : []),
    ...(record.testIntegrityPassed ? ["- Test integrity: passed."] : []),
    ...(record.archPassed ? ["- Architecture rules: passed."] : []),
    ...(record.pageShots?.length ? [`- Pages opened in a browser without broken layout: ${record.pagesOpened}. Nobody judged how they look. Open the screenshots of the pages that this slice changes: ${record.pageShots.join(", ")}`] : []),
  ].join("\n");
}

const usageReason = (error) => `The account has no usage left: ${oneLine(error, 200)}`;

// Twice what the most expensive finished Sonnet review cost in real runs.
const REVIEW_FLOOR_USD = 0.5;

/**
 * Reviews a slice that passed its gates. If the reviewer itself fails, only the review runs again: building the slice
 * again would pay for work that is already good. Returns the verdict (`ready`, `findings`), or `halt`: the outcome that
 * ends the run, with its `reason`.
 * @param openBudget may wait for money, then returns `{ halt }`, or `{ left }` with what it reserved, if anything. It must
 *   check and reserve in one step: between its answer and the review, another slice may look at the same money.
 * @param review runs one review with at most the given USD, records its cost and gives back what `openBudget` reserved
 */
async function reviewSlice({ slice, record, sliceMaxUsd, openBudget, review, isAborted = () => false }) {
  const floor = Math.min(sliceMaxUsd, REVIEW_FLOOR_USD);
  for (let attempt = 1; ; attempt++) {
    const { halt, left, reserved } = await openBudget(floor);
    if (halt) return { halt };
    if (left < floor - 1e-9) {
      return { halt: "budget_reached", reason: `The review of Slice ${slice.id} needs $${floor.toFixed(2)}, and $${Math.max(0, left).toFixed(2)} is left. Raise --max-usd.` };
    }
    const budget = Math.min(sliceMaxUsd, left);
    const rev = await review(budget, reserved);
    if (rev?.aborted || isAborted()) return { halt: "aborted" };
    record.reviewSeconds = (record.reviewSeconds ?? 0) + (rev?.seconds ?? 0);
    if (rev?.tokens) {
      const before = record.reviewTokens ?? {};
      record.reviewTokens = Object.fromEntries(Object.entries(rev.tokens).map(([k, n]) => [k, (Number(before[k]) || 0) + (Number(n) || 0)]));
    }
    if (rev?.runtime) record.reviewRuntime = rev.runtime;
    if (rev?.failoverFrom) { record.reviewFailoverFrom = rev.failoverFrom; record.reviewFailoverTo = rev.failoverTo; }
    if (!rev?.error) {
      if (rev?.summary) record.reviewSummary = clip(String(rev.summary).trim(), 6000, CUT);
      delete record.reviewError;
      record.reviewReady = Boolean(rev?.ready);
      return { ready: record.reviewReady, findings: rev?.findings };
    }
    record.reviewError = rev.error;
    if (isUsageLimitError(rev.error)) return { halt: "usage_limit", reason: usageReason(rev.error) };
    if (isBudgetError(rev.error)) {
      return { halt: "budget_reached", reason: `The review of Slice ${slice.id} used up its $${budget.toFixed(2)}. Raise --slice-max-usd or --max-usd.` };
    }
    if (attempt === 2) return { halt: "blocked", reason: `Slice ${slice.id} passed its gates, but the reviewer failed twice: ${oneLine(rev.error, 120)}` };
  }
}

function buildSlicePrompt({ milestone, slice, roadmapRel, retryNote, mode, parallelWorker = false, loopCommits = false, check = null, ui = null, contextMap = "", lastBlock = "" }) {
  const instrFile = mode === "personal" ? "CLAUDE.local.md" : "AGENTS.md";
  const leaseLine = parallelWorker && slice.paths?.length
    ? `Path lease (strict): modify ONLY files matching ${slice.paths.join(", ")}. Do NOT edit ${roadmapRel}; the integration merge queue marks this slice done after verification.`
    : parallelWorker
      ? `Do NOT edit ${roadmapRel}; the integration merge queue marks this slice done after verification.`
      : `Follow ${instrFile}, .claude/HANDOFF.md, and bieber-forge:work (fresh-context Ralph Loop iteration: complete ONLY this one slice, keep checks green, update roadmap status to done, and stop).`;
  const parts = [
    `Execute Slice ${slice.id} (${slice.goal}) in Milestone ${milestone.id} from ${roadmapRel}.`,
    `Requirements: ${slice.reqs.length ? slice.reqs.join(", ") : "see roadmap"}.`,
    `PO Demo Criteria: ${slice.demoCriteria || "see roadmap"}.`,
    parallelWorker
      ? `Follow ${instrFile}, .claude/HANDOFF.md, and bieber-forge:work (parallel worker iteration: complete ONLY this one slice, keep checks green, and stop). ${leaseLine}`
      : leaseLine,
    "Do not write .claude/HANDOFF.md: the loop maintains it. If you hit an [OPEN] product ambiguity or a Red Zone requiring PO approval, end your reply with one line that starts with `FORGE-BLOCKED: ` and states the exact PO question, and stop immediately.",
  ];
  parts.push("End your reply with what the product owner must know before signing off, in the language you use with them. Write one line for each point and start it with `FORGE-NOTE: `: what you could not run or see, a fault you know of and left, a choice you made for them. Write at most five lines, the most important first. Leave out what the project documents already say, and work that another slice of the roadmap will do. The demo report shows only these lines. If there is nothing, write `FORGE-NOTE: none`.");
  if (checkCommand(check)) parts.push(`Run the project check as \`${checkCommand(check)}\`. You are already in the project folder, so do not start a command with cd: a command that changes folder before git is refused as a whole.`);
  if (ui?.pages) parts.push("After you change what a page shows, run `node .claude/hooks/forge-ui.mjs`. It opens the pages on a phone and on a computer screen. Then open the screenshots that it lists in .forge-look/ and look at them: the gate finds broken layout, not a bad one.");
  if (loopCommits) parts.push("Do not run git add or git commit: the loop commits this slice after its gates pass. A missing commit is not a blocker.");
  if (lastBlock) parts.push(`The last run stopped on this slice: "${lastBlock}". If this is a question that the project documents still do not answer, stop again with the FORGE-BLOCKED line and do not guess. If it is a failure, fix its cause.`);
  if (contextMap) parts.push(`## Codebase Blast-Radius Map\n\n${contextMap}`);
  if (retryNote) parts.push(`Previous attempt failed verification:\n${retryNote}\nFix the root cause without weakening tests.`);
  return parts.join("\n\n");
}

function validateNumber(name, value, min, max = Infinity) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be a finite number between ${min} and ${max}, got ${value}`);
  }
}

async function runParallelMilestone({
  callerRoot,
  root,
  roadmapPath,
  roadmapRel,
  mode,
  config,
  milestone,
  maxSlices,
  maxRetries,
  maxUsd,
  sliceMaxUsd,
  maxTokens = null,
  parallel,
  mutate,
  modelSmall = null,
  model = null,
  modelLarge = null,
  escalateModel = null,
  contextMap = true,
  allowMetaEdits = false,
  branch,
  wtExcludePaths = [],
  env,
  adapter,
  finalize,
  lastBlocks,
  workerTools,
}) {
  const runs = [];
  let spent = 0;
  let tokensSpent = 0;
  const warnings = [];
  const addWarning = (m) => { if (m && !warnings.includes(m)) warnings.push(m); };
  const recordUsage = (res, fallbackRuntime) => {
    tokensSpent += sumTokens(res?.tokens);
    const rt = res?.runtime ?? fallbackRuntime ?? "claude";
    if ((rt === "codex" || rt === "gemini") && !(res?.usd > 0)) {
      addWarning(maxTokens !== null
        ? `USD cost is unmetered for ${rt}; stopping between sessions at --max-tokens (${maxTokens}) instead.`
        : `USD cost is unmetered for ${rt}; pass --max-tokens to stop between sessions once that many tokens are used.`);
    }
    if (res?.timedOut) addWarning("A timed-out session may have incurred unmetered provider cost.");
    if (res?.warning) addWarning(res.warning);
  };
  const usageMeta = () => ({ spent, tokensSpent, ...(maxTokens !== null ? { maxTokens } : {}), ...(warnings.length ? { warnings } : {}) });
  // Track active USD reservations as exact token objects (never += / -= float drift).
  const reservations = new Set();
  const reservedUsd = () => {
    let sum = 0;
    for (const r of reservations) sum += r.amount;
    return sum;
  };
  let slicesCompleted = 0;
  let activeMilestoneId = milestone;
  let verifiedHead = git(root, "rev-parse", "HEAD");
  const inFlight = new Set();
  const attemptCounts = new Map();
  const retryNotes = new Map();
  const abortController = new AbortController();
  let haltState = null;
  let haltHandoff = null;
  let mergeChain = Promise.resolve();
  const activePromises = new Set();
  const budgetWaiters = new Set();

  const floor = Math.min(sliceMaxUsd, 0.25);
  const EPS = 1e-9;
  const whole = Math.floor((maxUsd + EPS) / sliceMaxUsd);
  const affordable = whole + (maxUsd - whole * sliceMaxUsd + EPS >= floor ? 1 : 0);
  if (affordable < parallel) addWarning(`Only ${affordable} of ${parallel} slices can run at the same time: each one reserves up to $${sliceMaxUsd} (--slice-max-usd) of the $${maxUsd} (--max-usd).`);

  const notifyBudgetWaiters = () => {
    for (const wake of [...budgetWaiters]) {
      budgetWaiters.delete(wake);
      wake();
    }
  };
  const waitForBudgetChange = () => new Promise((resolve) => {
    if (abortController.signal.aborted) { resolve(); return; }
    const wake = () => { abortController.signal.removeEventListener("abort", wake); budgetWaiters.delete(wake); resolve(); };
    budgetWaiters.add(wake);
    abortController.signal.addEventListener("abort", wake, { once: true });
  });

  /**
   * Starts no new slice. Slices that run now finish and are merged, because their sessions are paid for anyway.
   * `stopOthers` stops them too: for an interrupt, a token limit that is used up, or a fault of the loop itself.
   */
  const triggerHalt = (stateObj, handoffInfo = null, { stopOthers = false } = {}) => {
    if (!haltState) {
      haltState = stateObj;
      haltHandoff = handoffInfo;
    } else if (stateObj.outcome === "blocked" && stateObj.slice) {
      (haltState.alsoBlocked ??= []).push({ slice: stateObj.slice, reason: oneLine(stateObj.reason) });
    }
    if (stopOthers || stateObj.outcome === "token_budget_reached") abortController.abort();
    notifyBudgetWaiters();
  };

  let sigCleanupStarted = false;
  const onSignal = (sig) => {
    if (sigCleanupStarted) return;
    sigCleanupStarted = true;
    triggerHalt({ outcome: "blocked", milestone: activeMilestoneId, reason: `Interrupted by ${sig}` }, null, { stopOthers: true });
    Promise.allSettled([...activePromises])
      .then(() => mergeChain)
      .finally(() => { process.exit(sig === "SIGINT" ? 130 : 143); });
  };
  const onSigInt = () => onSignal("SIGINT");
  const onSigTerm = () => onSignal("SIGTERM");
  process.on("SIGINT", onSigInt);
  process.on("SIGTERM", onSigTerm);

  const enqueueMerge = (fn) => {
    const p = mergeChain.then(fn, fn);
    mergeChain = p.catch(() => {});
    return p;
  };

  const runOneWorker = async (pick, attempt, reserveToken) => {
    const slice = pick.slice;
    const mId = pick.milestone.id;
    let workerWt = null;
    let keepBranch = false;
    let settledReserve = false;
    const releaseReserve = (actualUsd) => {
      if (settledReserve) return;
      settledReserve = true;
      reservations.delete(reserveToken);
      spent += actualUsd;
      notifyBudgetWaiters();
    };

    try {
      const baseRef = verifiedHead;
      workerWt = createWorkerWorktree(root, { sliceId: slice.id, baseRef });
      if (mode === "personal") copyPersonalSetupToWorktree(root, workerWt.worktreeDir);
      const wtDir = workerWt.worktreeDir;
      clearStaleBlock(wtDir);

      const tier = selectSliceModel(slice, attempt, { modelSmall, model, modelLarge, escalateModel });
      const workerMap = buildWorkerContextMap(wtDir, slice, contextMap);
      const prompt = buildSlicePrompt({
        milestone: pick.milestone,
        slice,
        roadmapRel,
        retryNote: retryNotes.get(slice.id) || "",
        mode,
        parallelWorker: true,
        loopCommits: true,
        check: config.check,
        ui: config.ui,
        contextMap: workerMap,
        lastBlock: lastBlocks.get(slice.id),
      });
      const harnessSnapshot = snapshotHarnessState(wtDir, config.check);
      const res = await adapter.runSlice({
        dir: wtDir,
        milestone: pick.milestone,
        slice,
        prompt,
        maxUsd: reserveToken.amount,
        allowedTools: workerTools,
        ...(tier.model ? { model: tier.model } : {}),
        attempt,
        signal: abortController.signal,
      });
      releaseReserve(res?.usd ?? 0);
      recordUsage(res, adapter.name);

      const actualModel = res && Object.prototype.hasOwnProperty.call(res, "model") ? res.model : (res?.failoverFrom ? null : tier.model);
      const record = {
        milestone: mId,
        slice: slice.id,
        attempt,
        usd: res?.usd ?? 0,
        seconds: res?.seconds ?? 0,
        runtime: res?.runtime ?? adapter.name ?? "claude",
        ...(actualModel ? { model: actualModel } : {}),
        ...(tier.escalated ? { escalated: true } : {}),
        ...(res?.tokens ? { tokens: res.tokens } : {}),
        ...(res?.timedOut ? { timedOut: true } : {}),
        ...(res?.failoverFrom ? { failoverFrom: res.failoverFrom, failoverTo: res.failoverTo } : {}),
        ...(res?.failoverChain ? { failoverChain: res.failoverChain } : {}),
        ...(res?.aborted ? { aborted: true } : {}),
        error: res?.error ?? null,
        passed: false,
      };
      runs.push(record);

      const markAborted = () => { record.aborted = true; };
      if (res?.aborted && !(res.usd > 0)) addWarning(`The session of Slice ${slice.id} was stopped while it ran. Its cost is not known and not counted.`);
      if (res?.aborted || abortController.signal.aborted) { markAborted(); return; }

      const failAttempt = (symptom) => {
        if (maxTokens !== null && tokensSpent >= maxTokens) {
          triggerHalt({ outcome: "token_budget_reached", milestone: mId, nextSlice: slice.id });
          return;
        }
        retryNotes.set(slice.id, symptom);
        if (attempt >= 1 + maxRetries) {
          triggerHalt(
            { outcome: "blocked", milestone: mId, slice: slice.id, reason: oneLine(symptom) },
            { state: "blocked", milestone: mId, slice: slice.id, reason: symptom, branch },
          );
        }
      };

      if (isUsageLimitError(res?.error)) {
        triggerHalt({ outcome: "usage_limit", milestone: mId, nextSlice: slice.id, reason: usageReason(res.error) });
        return;
      }
      if (res?.error) { failAttempt(`Session error: ${res.error}`); return; }
      lastBlocks.heard(slice.id);
      Object.assign(record, reportOf(res?.text));

      const handoff = readHandoffState(wtDir);
      const asked = blockedReply(res?.text);
      if (handoff.state === "blocked" || asked) {
        const reason = asked || handoff.blockers || "Slice declared State: blocked in .claude/HANDOFF.md";
        triggerHalt(
          { outcome: "blocked", milestone: mId, slice: slice.id, reason, blockerSummary: asked || handoff.blockers },
          { state: "blocked", milestone: mId, slice: slice.id, reason, branch },
        );
        return;
      }

      const changed = changedFilesBetween(wtDir, baseRef, null);
      if (!changed.some((f) => f !== ".claude/HANDOFF.md")) {
        record.noChanges = true;
        triggerHalt(
          { outcome: "blocked", milestone: mId, slice: slice.id, reason: NO_CHANGE },
          { state: "blocked", milestone: mId, slice: slice.id, reason: NO_CHANGE, branch },
        );
        return;
      }
      const lease = checkPathLeaseCompliance(changed, slice.paths, [roadmapRel, ".claude/HANDOFF.md", ...(workerWt.copiedFiles ?? [])]);
      if (!lease.ok) {
        record.leasePassed = false;
        record.leaseViolations = lease.violations;
        failAttempt(`Path lease violation: modified file(s) outside declared Paths (${slice.paths.join(", ")}): ${lease.violations.join(", ")}`);
        return;
      }
      record.leasePassed = true;

      if (abortController.signal.aborted) { markAborted(); return; }
      const gates = await runSliceGates({
        dir: wtDir,
        baseCommit: baseRef,
        harnessSnapshot,
        slice,
        config,
        callerRoot,
        mutate,
        uiSkipCommand: true, // it may need a port that another worker holds; it runs after the merge
        allowMetaEdits,
        env,
        signal: abortController.signal,
        record,
      });
      if (gates.aborted || abortController.signal.aborted) { markAborted(); return; }
      record.uiWarnings?.forEach(addWarning);
      if (!gates.ok) {
        if (maxTokens !== null && tokensSpent >= maxTokens) {
          triggerHalt({ outcome: "token_budget_reached", milestone: mId, nextSlice: slice.id });
          return;
        }
        failAttempt(gates.symptom);
        return;
      }

      if (slice.risk === "large" && typeof adapter.runReviewer === "function") {
        const verdict = await reviewSlice({
          slice,
          record,
          sliceMaxUsd,
          isAborted: () => abortController.signal.aborted,
          async openBudget(reviewFloor) {
            if (maxTokens !== null && tokensSpent >= maxTokens) return { halt: "token_budget_reached" };
            // Siblings may hold almost the whole budget. Wait until they give back what they do not use.
            while (!abortController.signal.aborted && maxUsd - spent - reservedUsd() < reviewFloor - EPS && reservations.size > 0) {
              await waitForBudgetChange();
            }
            if (abortController.signal.aborted) return { halt: "aborted" };
            const left = maxUsd - spent - reservedUsd();
            if (left < reviewFloor - EPS) return { left };
            const reserved = { amount: Math.min(sliceMaxUsd, left) };
            reservations.add(reserved);
            return { left, reserved };
          },
          async review(budget, reserved) {
            let rev;
            try {
              const revMap = buildReviewerContextMap(wtDir, baseRef, contextMap);
              rev = await adapter.runReviewer({ dir: wtDir, milestone: pick.milestone, slice, baseCommit: baseRef, maxUsd: budget, contextMap: revMap, proof: gateProof(record, config.check), signal: abortController.signal });
              return rev;
            } finally {
              reservations.delete(reserved);
              spent += rev?.usd ?? 0;
              recordUsage(rev, adapter.name);
              notifyBudgetWaiters();
            }
          },
        });
        if (verdict.halt) {
          // The gates passed, so the work is worth keeping although nobody reviewed it.
          const kept = commitSlice(wtDir, { sliceId: slice.id, goal: slice.goal, excludePaths: [roadmapRel, ...(workerWt.copiedFiles ?? [])] });
          if (kept.committed) {
            keepBranch = true;
            const where = `The work of Slice ${slice.id} is not reviewed and not merged. It is on branch ${workerWt.branch}.`;
            if (verdict.halt === "aborted") addWarning(where);
            else verdict.reason = `${verdict.reason ?? LIMIT_REASONS[verdict.halt]} ${where}`;
          }
        }
        if (verdict.halt === "aborted") { markAborted(); return; }
        if (verdict.halt === "blocked") {
          triggerHalt(
            { outcome: "blocked", milestone: mId, slice: slice.id, reason: oneLine(verdict.reason) },
            { state: "blocked", milestone: mId, slice: slice.id, reason: verdict.reason, branch },
          );
          return;
        }
        if (verdict.halt) {
          triggerHalt({ outcome: verdict.halt, milestone: mId, nextSlice: slice.id, ...(verdict.reason ? { reason: verdict.reason } : {}) });
          return;
        }
        if (!verdict.ready) { failAttempt(`Independent reviewer reported not ready:\n${verdict.findings || "unresolved findings"}`); return; }
      }

      if (abortController.signal.aborted) { markAborted(); return; }

      // If the worker agent made local git commits inside wtDir, soft-reset back to baseRef so all commits + uncommitted edits squash cleanly into one slice commit.
      const wtHead = git(wtDir, "rev-parse", "HEAD");
      if (wtHead && wtHead !== baseRef) {
        const rs = spawnSync("git", ["reset", "--soft", baseRef], { cwd: wtDir, encoding: "utf8", windowsHide: true });
        if (rs.status !== 0) {
          failAttempt(`Failed to squash worker commits back to baseRef: ${(rs.stderr || rs.stdout || "git reset --soft failed").trim()}`);
          return;
        }
      }

      const committed = commitSlice(wtDir, {
        sliceId: slice.id,
        goal: slice.goal,
        excludePaths: [roadmapRel, ...(workerWt.copiedFiles ?? [])],
      });
      if (!committed.committed) {
        failAttempt(`Slice ${slice.id} produced no code changes to commit.`);
        return;
      }

      // Serial Merge Queue (FIFO mutex on integration worktree).
      // Verify post-merge gates BEFORE marking roadmap.md done or advancing verifiedHead so siblings never see speculative state.
      await enqueueMerge(async () => {
        if (abortController.signal.aborted) { markAborted(); return; }
        const preMergeHead = verifiedHead;
        const cp = cherryPickCommit(root, committed.hash, { excludePaths: [roadmapRel, ".claude/HANDOFF.md"] });
        if (!cp.ok) {
          record.postMergeFailed = true;
          failAttempt(`Serial Merge Queue cherry-pick conflict for Slice ${slice.id}: ${cp.error}`);
          return;
        }

        const postChk = await runCheck(root, config.check, env, abortController.signal);
        if (postChk.aborted || abortController.signal.aborted) { rollbackToCommit(root, preMergeHead); markAborted(); return; }
        if (!postChk.ok) {
          rollbackToCommit(root, preMergeHead);
          record.postMergeFailed = true;
          record.checkStatus = "failed";
          record.checkPassed = false;
          failAttempt(`Post-merge check failed:\n${postChk.output}`);
          return;
        }
        if (config.arch && config.arch !== false) {
          const postArch = await runArchCheck(root, config.arch, callerRoot, env, abortController.signal);
          if (postArch.aborted || abortController.signal.aborted) { rollbackToCommit(root, preMergeHead); markAborted(); return; }
          if (!postArch.ok) {
            rollbackToCommit(root, preMergeHead);
            record.postMergeFailed = true;
            record.archPassed = false;
            record.archViolations = postArch.violations.slice(0, 15);
            failAttempt(`Post-merge architecture check failed:\n- ${postArch.violations.slice(0, 15).join("\n- ")}`);
            return;
          }
        }
        if (config.ui && config.ui !== false) {
          const postUi = await runUiCheck(root, config.ui, { projectDir: callerRoot, env, signal: abortController.signal });
          if (postUi.aborted || abortController.signal.aborted) { rollbackToCommit(root, preMergeHead); markAborted(); return; }
          recordPages(record, postUi);
          if (!postUi.ok) {
            rollbackToCommit(root, preMergeHead);
            record.postMergeFailed = true;
            record.uiPassed = false;
            record.uiViolations = postUi.violations.slice(0, 15);
            failAttempt(`Post-merge UI check failed:\n- ${postUi.violations.slice(0, 15).join("\n- ")}`);
            return;
          }
        }
        if (config.holdout !== false) {
          const postHold = await runBlindHoldout(root, "--slice", slice.id, callerRoot, env, abortController.signal);
          if (postHold.aborted || abortController.signal.aborted) { rollbackToCommit(root, preMergeHead); markAborted(); return; }
          if (!postHold.ok) {
            rollbackToCommit(root, preMergeHead);
            record.postMergeFailed = true;
            record.holdoutPassed = false;
            record.holdoutSymptoms = postHold.symptoms;
            failAttempt(`Post-merge holdout failed:\n- ${postHold.symptoms.join("\n- ")}`);
            return;
          }
        }

        // All post-merge checks passed — now mark roadmap done and commit cleanly on the integration branch.
        const prevRoadmap = readText(roadmapPath);
        markSliceStatus(roadmapPath, slice.id, "done");
        try {
          const intCommit = commitSlice(root, { sliceId: slice.id, goal: slice.goal, excludePaths: wtExcludePaths });
          if (intCommit.committed) record.commit = intCommit.hash;
          verifiedHead = git(root, "rev-parse", "HEAD");
        } catch (e) {
          rollbackToCommit(root, preMergeHead);
          if (prevRoadmap !== null) fs.writeFileSync(roadmapPath, prevRoadmap);
          record.postMergeFailed = true;
          failAttempt(`Slice ${slice.id} passed verification, but integration commit failed: ${e.message}`);
          return;
        }
        record.passed = true;
        slicesCompleted++;
      });
    } catch (e) {
      if (!abortController.signal.aborted) {
        const msg = e?.message || String(e);
        triggerHalt(
          { outcome: "blocked", milestone: mId, slice: slice.id, reason: oneLine(`Worker error: ${msg}`) },
          { state: "blocked", milestone: mId, slice: slice.id, reason: msg, branch },
          { stopOthers: true },
        );
      }
    } finally {
      releaseReserve(0);
      if (workerWt) removeLoopWorktree(callerRoot, workerWt.worktreeRoot, keepBranch ? null : workerWt.branch);
      inFlight.delete(slice.id);
    }
  };

  try {
    while (!haltState) {
      const roadmap = parseRoadmap(readText(roadmapPath));
      const slots = Math.min(parallel - inFlight.size, maxSlices - slicesCompleted - inFlight.size);
      if (slots > 0) {
        const batch = pickReadyBatch(roadmap, activeMilestoneId, { inFlight: [...inFlight], maxBatch: slots });
        for (const pick of batch) {
          activeMilestoneId = pick.milestone.id;
          if (maxTokens !== null && tokensSpent >= maxTokens) {
            if (inFlight.size === 0) {
              triggerHalt({ outcome: "token_budget_reached", milestone: activeMilestoneId, nextSlice: pick.slice.id });
            }
            break;
          }
          const avail = maxUsd - spent - reservedUsd();
          if (avail + EPS < floor) {
            if (inFlight.size === 0) {
              triggerHalt({ outcome: "budget_reached", milestone: activeMilestoneId, nextSlice: pick.slice.id });
            }
            break;
          }
          const reserveToken = { amount: Math.min(sliceMaxUsd, avail) };
          reservations.add(reserveToken);
          const nextAttempt = (attemptCounts.get(pick.slice.id) ?? 0) + 1;
          attemptCounts.set(pick.slice.id, nextAttempt);
          inFlight.add(pick.slice.id);
          const p = runOneWorker(pick, nextAttempt, reserveToken).finally(() => activePromises.delete(p));
          activePromises.add(p);
        }
      }

      if (haltState) break;
      if (activePromises.size > 0) {
        await Promise.race(activePromises);
        continue;
      }

      // No active workers left — check termination condition.
      if (slicesCompleted >= maxSlices) {
        return finalize({ outcome: "max_slices_reached", milestone: activeMilestoneId, slicesCompleted, ...usageMeta(), runs });
      }
      const finalMap = parseRoadmap(readText(roadmapPath));
      const scope = activeMilestoneId
        ? finalMap.milestones.filter((m) => m.id.toLowerCase() === activeMilestoneId.toLowerCase())
        : finalMap.milestones;
      const blockedM = scope.find((m) => m.slices.some((s) => s.status !== "done"));
      if (blockedM) {
        const unfinished = blockedM.slices.filter((s) => s.status !== "done");
        const reason = `Milestone ${blockedM.id} has unfinished non-runnable slice(s): ${unfinished.map((s) => `${s.id} (${s.status})`).join(", ")}`;
        writeHandoffStatus(root, { state: "blocked", milestone: blockedM.id, slice: unfinished[0].id, reason, branch });
        return finalize({ outcome: "blocked", milestone: blockedM.id, reason, ...usageMeta(), runs });
      }
      const targetM = scope.at(-1);
      if (!targetM || !targetM.slices.length) {
        const mId = targetM?.id || activeMilestoneId || "none";
        const reason = `No slices found in ${roadmapRel} for milestone "${mId}".`;
        writeHandoffStatus(root, { state: "blocked", milestone: mId, slice: "none", reason, branch });
        return finalize({ outcome: "blocked", milestone: mId, reason, ...usageMeta(), runs });
      }
      const mId = targetM.id;
      if (config.holdout !== false) {
        const mHoldout = await runBlindHoldout(root, "--milestone", mId, callerRoot, env);
        if (!mHoldout.ok) {
          const reason = `Milestone ${mId} holdout failed: ${mHoldout.symptoms.join("; ")}`;
          writeHandoffStatus(root, { state: "blocked", milestone: mId, slice: "milestone", reason, branch });
          return finalize({ outcome: "blocked", milestone: mId, reason, ...usageMeta(), runs });
        }
      }
      const demoSummary = targetM.slices.map((s) => `${s.id} (${s.reqs.join(",") || "no REQ"}): ${s.demoCriteria || s.goal}`).join("; ");
      const demoMeta = generateMilestoneDemo(root, mId, { outcome: "milestone_demo", milestone: mId, spent: Number(spent.toFixed(4)), runs });
      writeHandoffStatus(root, { state: "milestone_demo", milestone: mId, slice: "complete", branch, demoBundle: demoMeta.demoBundle ?? null });
      return finalize({ outcome: "milestone_demo", milestone: mId, demoSummary, ...demoMeta, ...usageMeta(), runs });
    }
    await Promise.allSettled([...activePromises]);
  } finally {
    process.off("SIGINT", onSigInt);
    process.off("SIGTERM", onSigTerm);
    if (activePromises.size > 0) {
      abortController.abort();
      notifyBudgetWaiters();
      await Promise.allSettled([...activePromises]);
    }
    await mergeChain;
  }
  return finalize({ ...haltState, ...usageMeta(), runs }, haltHandoff);
}

export async function runFactoryLoop({
  dir,
  milestone = null,
  maxSlices = 5,
  maxRetries = 2,
  maxUsd = 10,
  sliceMaxUsd: sliceLimit = null,
  maxTokens = null,
  parallel = 1,
  mutate = false,
  modelSmall = null,
  model = null,
  modelLarge = null,
  escalateModel = null,
  contextMap = true,
  allowNoCheck = false,
  allowMetaEdits = false,
  allowDirty = false,
  allowTools = [],
  dryRun = false,
  worktree = false,
  worktreeBranch = null,
  commitSlices = null,
  rollbackOnFail = false,
  env = {},
  runner,
} = {}) {
  validateNumber("maxSlices", maxSlices, 1);
  if (allowTools.some((t) => !String(t).trim())) throw new Error('--allow-tool needs a permission rule, for example "Bash(npm start)"');
  validateNumber("maxRetries", maxRetries, 0);
  validateNumber("maxUsd", maxUsd, 0.01);
  if (sliceLimit !== null) validateNumber("sliceMaxUsd", sliceLimit, 0.01);
  if (maxTokens !== null && (!Number.isInteger(maxTokens) || maxTokens < 1)) {
    throw new Error(`maxTokens must be a positive integer, got ${maxTokens}`);
  }
  if (!Number.isInteger(parallel) || parallel < 1 || parallel > 8) {
    throw new Error(`parallel must be an integer between 1 and 8, got ${parallel}`);
  }
  // Each running slice reserves its whole limit, so the default has to fit as often as slices run.
  const sliceMaxUsd = sliceLimit ?? Math.max(REVIEW_FLOOR_USD, Math.min(3, maxUsd / parallel));

  const callerRoot = path.resolve(dir || ".");
  const { mode, config } = forgeConfig(callerRoot);
  const hasCheckCmd = Boolean(resolveCheckCommand(config.check));
  if (!dryRun && !allowNoCheck && !hasCheckCmd) {
    const cfgLabel = mode === "personal" ? ".claude/forge.local.json" : ".claude/forge.json";
    throw new Error(`No project check command is configured in ${cfgLabel}. In a new project, build Slice S1.1 in a session with /bieber-forge:work, which sets check.command, and commit it before starting the loop. Otherwise set check.command (or pass --allow-no-check to run unverified).`);
  }
  const docRoot = mode === "personal" ? ".claude" : "docs";
  const roadmapRel = `${docRoot}/roadmap.md`;
  const callerRoadmapPath = path.join(callerRoot, roadmapRel);
  if (!exists(callerRoot, roadmapRel)) throw new Error(`No roadmap found at ${roadmapRel}. Run /bieber-forge:design first.`);

  const initialRoadmap = parseRoadmap(readText(callerRoadmapPath));
  if (initialRoadmap.status !== "approved") {
    throw new Error(`${roadmapRel} has Status: ${initialRoadmap.status}. PO approval ("Status: approved") is required before running factory-loop.`);
  }
  const dagValidation = validateRoadmapDag(initialRoadmap);
  if (dagValidation.errors.length) {
    throw new Error(`Invalid roadmap DAG in ${roadmapRel}: ${dagValidation.errors.map((e) => e.message).join("; ")}`);
  }
  if (milestone && !initialRoadmap.milestones.some((m) => m.id.toLowerCase() === milestone.toLowerCase())) {
    throw new Error(`Milestone "${milestone}" was not found in ${roadmapRel}. Available: ${initialRoadmap.milestones.map((m) => m.id).join(", ") || "none"}`);
  }

  const isRepo = git(callerRoot, "rev-parse", "--git-dir") !== null;
  if (parallel > 1 && !isRepo) {
    throw new Error("--parallel > 1 requires a git repository for worker worktree isolation.");
  }
  const useWorktree = Boolean(worktree || parallel > 1);
  const shouldCommitSlices = commitSlices ?? useWorktree;
  if (rollbackOnFail && !shouldCommitSlices) {
    throw new Error("--rollback-on-fail requires --commit-slices (enabled by default with --worktree) so previously completed slices and uncommitted work cannot be destroyed.");
  }
  if (rollbackOnFail && allowDirty && !useWorktree) {
    throw new Error("--rollback-on-fail cannot be combined with --allow-dirty outside --worktree.");
  }
  if (isRepo && !allowDirty && !dryRun && !useWorktree) {
    const dirty = git(callerRoot, "status", "--porcelain", "-z", "-uall", "--", ".", ":(exclude).claude/HANDOFF.md");
    if (dirty) throw new Error("Working tree has uncommitted changes. Commit or stash them, or pass --allow-dirty.");
  }
  if (isRepo && useWorktree && !dryRun && !allowDirty && mode !== "personal") {
    const dirtyCfg = git(callerRoot, "status", "--porcelain", "-z", "--", roadmapRel, ".claude/forge.json");
    if (dirtyCfg) throw new Error(`${roadmapRel} or .claude/forge.json has uncommitted changes. Commit them before running --worktree so the worktree does not run stale HEAD config.`);
  }

  if (dryRun) {
    const sim = computeDryRunWaves(initialRoadmap, milestone, parallel, maxSlices);
    return {
      outcome: "dry_run",
      milestone: sim.milestone,
      planned: sim.planned,
      ...(parallel > 1 ? { waves: sim.waves } : {}),
      spent: 0,
      runs: [],
    };
  }

  let wtInfo = null;
  if (useWorktree) {
    const firstM = milestone || nextSlice(initialRoadmap, null)?.milestone?.id || "loop";
    wtInfo = createLoopWorktree(callerRoot, { milestone: firstM, branch: worktreeBranch });
    if (mode === "personal") copyPersonalSetupToWorktree(callerRoot, wtInfo.worktreeDir);
  }
  const root = wtInfo ? wtInfo.worktreeDir : callerRoot;
  const roadmapPath = path.join(root, roadmapRel);
  if (useWorktree) {
    const wtRoadmap = parseRoadmap(readText(roadmapPath));
    if (wtRoadmap.status !== "approved") {
      removeLoopWorktree(callerRoot, wtInfo.worktreeRoot, wtInfo.branch);
      throw new Error(`Worktree ${roadmapRel} has Status: ${wtRoadmap.status}. Commit approved ${roadmapRel} before running --worktree.`);
    }
  }
  const branch = isRepo ? (wtInfo?.branch || git(root, "branch", "--show-current") || "detached") : "no-git";
  const wtMeta = wtInfo ? { worktreeDir: wtInfo.worktreeDir, worktreeBranch: wtInfo.branch, copiedInclude: wtInfo.copiedFiles, skippedUnsafeInclude: wtInfo.skippedUnsafe } : {};

  const handoffBefore = readText(path.join(callerRoot, ".claude", "HANDOFF.md"));
  const finalize = (payload, handoffInfo = null) => {
    const full = { ...payload, ...wtMeta };
    const notes = [];
    // The result and the log of a run that cost money must survive a handoff that cannot be written.
    try {
      if (handoffInfo) writeHandoffStatus(root, { ...handoffInfo, others: payload.alsoBlocked });
      if (LIMIT_REASONS[payload.outcome]) {
        const next = payload.nextSlice ?? nextSlice(parseRoadmap(readText(roadmapPath)), payload.milestone)?.slice.id;
        writeHandoffStatus(root, {
          state: "active",
          milestone: payload.milestone,
          slice: next,
          reason: payload.reason ?? LIMIT_REASONS[payload.outcome],
          branch,
          others: payload.alsoBlocked,
          nextStep: `${payload.outcome === "usage_limit" ? "When the account has usage again," : "Raise the limit or"} run factory-loop again to ${next ? `go on with ${next}` : `finish ${payload.milestone}`}.`,
        });
      }
      if (wtInfo) {
        notes.push(publishHandoff(callerRoot, root, { worktreeDir: wtInfo.worktreeDir, branch, milestone: payload.milestone, built: (payload.runs ?? []).some((r) => r.passed) }));
      } else if (writtenByOthers(handoffBefore) && LOOP_WROTE.test(readText(path.join(root, ".claude", "HANDOFF.md")) ?? "")) {
        notes.push(backupHandoff(callerRoot, handoffBefore));
      }
    } catch (e) {
      notes.push(`.claude/HANDOFF.md could not be written: ${e.message}`);
    }
    if (allowTools.length && /^(codex|gemini)$/.test(adapter.name)) notes.push(`--allow-tool has no effect with ${adapter.name}: only Claude Code workers use it.`);
    const warnings = [...(full.warnings ?? []), ...notes.filter(Boolean)];
    if (warnings.length) full.warnings = warnings;
    full.logFile = writeRunLog(callerRoot, { ...full, dir: callerRoot });
    return full;
  };

  const adapter = runner || createClaudeAdapter();
  const lastBlocks = lastBlocksOf(callerRoot);
  const workerTools = [...checkRules(config.check), ...gateRules(config), ...allowTools];

  if (parallel > 1) {
    return runParallelMilestone({
      callerRoot,
      root,
      roadmapPath,
      roadmapRel,
      mode,
      config,
      milestone,
      maxSlices,
      maxRetries,
      maxUsd,
      sliceMaxUsd,
      maxTokens,
      parallel,
      mutate,
      modelSmall,
      model,
      modelLarge,
      escalateModel,
      contextMap,
      allowMetaEdits,
      branch,
      wtExcludePaths: wtInfo?.copiedFiles ?? [],
      env,
      adapter,
      finalize,
      lastBlocks,
      workerTools,
    });
  }

  const runs = [];
  let spent = 0;
  let tokensSpent = 0;
  const warnings = [];
  const addWarning = (m) => { if (m && !warnings.includes(m)) warnings.push(m); };
  const recordUsage = (res, fallbackRuntime) => {
    tokensSpent += sumTokens(res?.tokens);
    const rt = res?.runtime ?? fallbackRuntime ?? "claude";
    if ((rt === "codex" || rt === "gemini") && !(res?.usd > 0)) {
      addWarning(maxTokens !== null
        ? `USD cost is unmetered for ${rt}; stopping between sessions at --max-tokens (${maxTokens}) instead.`
        : `USD cost is unmetered for ${rt}; pass --max-tokens to stop between sessions once that many tokens are used.`);
    }
    if (res?.timedOut) addWarning("A timed-out session may have incurred unmetered provider cost.");
    if (res?.warning) addWarning(res.warning);
  };
  const usageMeta = () => ({ spent, tokensSpent, ...(maxTokens !== null ? { maxTokens } : {}), ...(warnings.length ? { warnings } : {}) });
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
        return finalize({ outcome: "blocked", milestone: blockedM.id, reason, ...usageMeta(), runs });
      }
      const targetM = scope.at(-1);
      if (!targetM || !targetM.slices.length) {
        const mId = targetM?.id || activeMilestoneId || "none";
        const reason = `No slices found in ${roadmapRel} for milestone "${mId}".`;
        writeHandoffStatus(root, { state: "blocked", milestone: mId, slice: "none", reason, branch });
        return finalize({ outcome: "blocked", milestone: mId, reason, ...usageMeta(), runs });
      }
      const mId = targetM.id;
      if (config.holdout !== false) {
        const mHoldout = await runBlindHoldout(root, "--milestone", mId, callerRoot, env);
        if (!mHoldout.ok) {
          const reason = `Milestone ${mId} holdout failed: ${mHoldout.symptoms.join("; ")}`;
          writeHandoffStatus(root, { state: "blocked", milestone: mId, slice: "milestone", reason, branch });
          return finalize({ outcome: "blocked", milestone: mId, reason, ...usageMeta(), runs });
        }
      }
      const demoSummary = targetM.slices.map((s) => `${s.id} (${s.reqs.join(",") || "no REQ"}): ${s.demoCriteria || s.goal}`).join("; ");
      const demoMeta = generateMilestoneDemo(root, mId, { outcome: "milestone_demo", milestone: mId, spent: Number(spent.toFixed(4)), runs });
      writeHandoffStatus(root, { state: "milestone_demo", milestone: mId, slice: "complete", branch, demoBundle: demoMeta.demoBundle ?? null });
      return finalize({ outcome: "milestone_demo", milestone: mId, demoSummary, ...demoMeta, ...usageMeta(), runs });
    }

    activeMilestoneId = pick.milestone.id;
    const slice = pick.slice;
    if (maxTokens !== null && tokensSpent >= maxTokens) {
      return finalize({ outcome: "token_budget_reached", milestone: activeMilestoneId, nextSlice: slice.id, ...usageMeta(), runs });
    }
    const remaining = maxUsd - spent;
    if (remaining <= 0 || remaining < Math.min(sliceMaxUsd, 0.25)) {
      return finalize({ outcome: "budget_reached", milestone: activeMilestoneId, nextSlice: slice.id, ...usageMeta(), runs });
    }

    const baseCommit = isRepo ? git(root, "rev-parse", "HEAD") : null;
    // Taken once for all attempts. They share this folder, so a snapshot per attempt would accept what the last one tampered with.
    const harnessSnapshot = snapshotHarnessState(root, config.check);
    let lastSymptom = "";
    let sliceOk = false;

    for (let attempt = 1; attempt <= 1 + maxRetries; attempt++) {
      if (maxTokens !== null && tokensSpent >= maxTokens) {
        if (rollbackOnFail && isRepo && baseCommit) rollbackToCommit(root, baseCommit);
        else markSliceStatus(roadmapPath, slice.id, "in_progress");
        return finalize({ outcome: "token_budget_reached", milestone: activeMilestoneId, nextSlice: slice.id, ...usageMeta(), runs });
      }
      if (spent >= maxUsd) {
        if (rollbackOnFail && isRepo && baseCommit) rollbackToCommit(root, baseCommit);
        else markSliceStatus(roadmapPath, slice.id, "in_progress");
        return finalize({ outcome: "budget_reached", milestone: activeMilestoneId, nextSlice: slice.id, ...usageMeta(), runs });
      }

      const tier = selectSliceModel(slice, attempt, { modelSmall, model, modelLarge, escalateModel });
      const workerMap = buildWorkerContextMap(root, slice, contextMap);
      const prompt = buildSlicePrompt({ milestone: pick.milestone, slice, roadmapRel, retryNote: lastSymptom, mode, loopCommits: Boolean(shouldCommitSlices), check: config.check, ui: config.ui, contextMap: workerMap, lastBlock: lastBlocks.get(slice.id) });
      const attemptBudget = Math.min(sliceMaxUsd, Math.max(0.01, maxUsd - spent));
      clearStaleBlock(root);
      const treeBefore = isRepo && baseCommit ? treeFingerprint(root, baseCommit, roadmapRel) : null;
      const res = await adapter.runSlice({
        dir: root,
        milestone: pick.milestone,
        slice,
        prompt,
        maxUsd: attemptBudget,
        allowedTools: workerTools,
        ...(tier.model ? { model: tier.model } : {}),
        attempt,
      });
      spent += res?.usd ?? 0;
      recordUsage(res, adapter.name);
      const actualModel = res && Object.prototype.hasOwnProperty.call(res, "model") ? res.model : (res?.failoverFrom ? null : tier.model);
      const record = {
        milestone: activeMilestoneId,
        slice: slice.id,
        attempt,
        usd: res?.usd ?? 0,
        seconds: res?.seconds ?? 0,
        runtime: res?.runtime ?? adapter.name ?? "claude",
        ...(actualModel ? { model: actualModel } : {}),
        ...(tier.escalated ? { escalated: true } : {}),
        ...(res?.tokens ? { tokens: res.tokens } : {}),
        ...(res?.timedOut ? { timedOut: true } : {}),
        ...(res?.failoverFrom ? { failoverFrom: res.failoverFrom, failoverTo: res.failoverTo } : {}),
        ...(res?.failoverChain ? { failoverChain: res.failoverChain } : {}),
        error: res?.error ?? null,
        passed: false,
      };
      runs.push(record);

      if (res?.error) {
        markSliceStatus(roadmapPath, slice.id, "in_progress");
        if (isUsageLimitError(res.error)) {
          if (rollbackOnFail && isRepo && baseCommit) rollbackToCommit(root, baseCommit);
          return finalize({ outcome: "usage_limit", milestone: activeMilestoneId, nextSlice: slice.id, reason: usageReason(res.error), ...usageMeta(), runs });
        }
        lastSymptom = `Session error: ${res.error}`;
        continue;
      }
      lastBlocks.heard(slice.id);
      Object.assign(record, reportOf(res?.text));

      const handoff = readHandoffState(root);
      const asked = blockedReply(res?.text);
      if (handoff.state === "blocked" || asked) {
        markSliceStatus(roadmapPath, slice.id, "in_progress");
        const reason = asked || handoff.blockers || "Slice declared State: blocked in .claude/HANDOFF.md";
        if (handoff.state !== "blocked") writeHandoffStatus(root, { state: "blocked", milestone: activeMilestoneId, slice: slice.id, reason, branch });
        return finalize({ outcome: "blocked", milestone: activeMilestoneId, slice: slice.id, reason, blockerSummary: asked || handoff.blockers, ...usageMeta(), runs });
      }

      if (treeBefore !== null && treeFingerprint(root, baseCommit, roadmapRel) === treeBefore) {
        record.noChanges = true;
        lastSymptom = lastSymptom ? `${NO_CHANGE} Before that: ${lastSymptom}` : NO_CHANGE;
        break;
      }

      const gates = await runSliceGates({
        dir: root,
        baseCommit,
        harnessSnapshot,
        slice,
        config,
        callerRoot,
        mutate,
        allowMetaEdits,
        env,
        record,
      });
      record.uiWarnings?.forEach(addWarning);
      if (!gates.ok) {
        markSliceStatus(roadmapPath, slice.id, "in_progress");
        lastSymptom = gates.symptom;
        continue;
      }

      const updated = parseRoadmap(readText(roadmapPath));
      const updatedSlice = findSlice(updated, activeMilestoneId, slice.id);
      if (!updatedSlice || updatedSlice.status !== "done") {
        lastSymptom = `Checks passed, but ${roadmapRel} marks Slice ${slice.id} as "${updatedSlice?.status ?? "missing"}" instead of "done".`;
        continue;
      }

      if (slice.risk === "large" && typeof adapter.runReviewer === "function") {
        const verdict = await reviewSlice({
          slice,
          record,
          sliceMaxUsd,
          openBudget: () => (maxTokens !== null && tokensSpent >= maxTokens ? { halt: "token_budget_reached" } : { left: maxUsd - spent }),
          async review(budget) {
            const revMap = buildReviewerContextMap(root, baseCommit, contextMap);
            const rev = await adapter.runReviewer({ dir: root, milestone: pick.milestone, slice, baseCommit, maxUsd: budget, contextMap: revMap, proof: gateProof(record, config.check) });
            spent += rev?.usd ?? 0;
            recordUsage(rev, adapter.name);
            return rev;
          },
        });
        if (LIMIT_REASONS[verdict.halt]) {
          if (rollbackOnFail && isRepo && baseCommit) rollbackToCommit(root, baseCommit);
          else markSliceStatus(roadmapPath, slice.id, "in_progress");
          return finalize({ outcome: verdict.halt, milestone: activeMilestoneId, nextSlice: slice.id, ...(verdict.reason ? { reason: verdict.reason } : {}), ...usageMeta(), runs });
        }
        if (verdict.halt) {
          lastSymptom = verdict.reason ?? `The review of Slice ${slice.id} was aborted.`;
          break;
        }
        if (!verdict.ready) {
          markSliceStatus(roadmapPath, slice.id, "in_progress");
          lastSymptom = `Independent reviewer reported not ready:\n${verdict.findings || "unresolved findings"}`;
          continue;
        }
      }

      sliceOk = true;
      break;
    }

    if (!sliceOk) {
      if (rollbackOnFail && isRepo && baseCommit) rollbackToCommit(root, baseCommit);
      else markSliceStatus(roadmapPath, slice.id, "in_progress");
      writeHandoffStatus(root, { state: "blocked", milestone: activeMilestoneId, slice: slice.id, reason: lastSymptom || "retries exhausted", branch });
      return finalize({ outcome: "blocked", milestone: activeMilestoneId, slice: slice.id, reason: oneLine(lastSymptom || "retries exhausted"), ...usageMeta(), runs });
    }

    if (shouldCommitSlices && isRepo) {
      try {
        const committed = commitSlice(root, { sliceId: slice.id, goal: slice.goal, excludePaths: wtInfo?.copiedFiles ?? [] });
        if (committed.committed && runs.length) runs[runs.length - 1].commit = committed.hash;
      } catch (e) {
        const reason = `Slice ${slice.id} passed verification, but git commit failed: ${e.message}`;
        writeHandoffStatus(root, { state: "blocked", milestone: activeMilestoneId, slice: slice.id, reason, branch });
        return finalize({ outcome: "blocked", milestone: activeMilestoneId, slice: slice.id, reason: oneLine(reason), ...usageMeta(), runs });
      }
    }
    if (runs.length) runs[runs.length - 1].passed = true;

    slicesCompleted++;
  }

  return finalize({ outcome: "max_slices_reached", milestone: activeMilestoneId, slicesCompleted, ...usageMeta(), runs });
}

async function runCli() {
  const text = { type: "string" };
  const flag = { type: "boolean" };
  const { values: v } = parseArgs({ options: {
    dir: { ...text, default: "." }, milestone: text,
    "max-slices": { ...text, default: "5" }, "max-retries": { ...text, default: "2" },
    "max-usd": { ...text, default: "10" }, "slice-max-usd": text,
    "max-tokens": text,
    parallel: { ...text, default: "1" }, mutate: flag,
    runner: { ...text, default: "claude" }, fallback: { type: "string", multiple: true, default: [] },
    "reviewer-runner": { ...text, default: "same" },
    model: text, "model-small": text, "model-large": text, "escalate-model": text,
    "reviewer-model": { ...text, default: "opus" },
    "codex-model": text, "gemini-model": text,
    "no-context-map": flag, "allow-no-check": flag, "allow-meta-edits": flag,
    "permission-mode": { ...text, default: "acceptEdits" },
    worktree: flag, "worktree-branch": text, "commit-slices": flag, "rollback-on-fail": flag,
    "allow-tool": { type: "string", multiple: true, default: [] },
    "allow-dirty": flag, "dry-run": flag, json: flag,
  } });

  const VALID_RUNNERS = ["claude", "codex", "gemini"];
  if (!VALID_RUNNERS.includes(v.runner)) throw new Error(`--runner must be claude, codex, or gemini, got "${v.runner}"`);
  if (!["same", ...VALID_RUNNERS].includes(v["reviewer-runner"])) throw new Error(`--reviewer-runner must be same, claude, codex, or gemini, got "${v["reviewer-runner"]}"`);

  const claudeDefaultModel = v.runner === "claude" ? (v.model || "sonnet") : "sonnet";
  const codexDefaultModel = v.runner === "codex" ? (v.model ?? v["codex-model"] ?? null) : (v["codex-model"] ?? null);
  const geminiDefaultModel = v.runner === "gemini" ? (v.model ?? v["gemini-model"] ?? null) : (v["gemini-model"] ?? null);
  const adapterCache = new Map();
  const makeAdapter = (name) => {
    if (adapterCache.has(name)) return adapterCache.get(name);
    const created = name === "codex"
      ? createCodexAdapter({ model: codexDefaultModel, reviewerModel: codexDefaultModel })
      : name === "gemini"
        ? createGeminiAdapter({ model: geminiDefaultModel, reviewerModel: geminiDefaultModel })
        : createClaudeAdapter({ model: claudeDefaultModel, reviewerModel: v["reviewer-model"], permissionMode: v["permission-mode"] });
    adapterCache.set(name, created);
    return created;
  };

  const rawFallbacks = (v.fallback ?? [])
    .flatMap((entry) => String(entry).split(","))
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s && s !== "none");
  const fallbackNames = [...new Set(rawFallbacks)];
  for (const fn of fallbackNames) {
    if (!VALID_RUNNERS.includes(fn)) throw new Error(`--fallback entries must be claude, codex, or gemini, got "${fn}"`);
  }

  const primary = makeAdapter(v.runner);
  const fallbacks = fallbackNames.filter((fn) => fn !== v.runner).map(makeAdapter);
  const reviewerPrimary = (v["reviewer-runner"] === "same" || v["reviewer-runner"] === v.runner) ? primary : makeAdapter(v["reviewer-runner"]);
  const runner = (fallbacks.length || reviewerPrimary !== primary)
    ? createFailoverAdapter({ primary, fallbacks, reviewerPrimary })
    : primary;

  const primaryDefaultModel = v.runner === "claude"
    ? (v.model || "sonnet")
    : v.runner === "codex"
      ? (v.model ?? v["codex-model"] ?? null)
      : (v.model ?? v["gemini-model"] ?? null);

  const result = await runFactoryLoop({
    dir: v.dir,
    milestone: v.milestone ?? null,
    maxSlices: Number(v["max-slices"]),
    maxRetries: Number(v["max-retries"]),
    maxUsd: Number(v["max-usd"]),
    sliceMaxUsd: v["slice-max-usd"] !== undefined ? Number(v["slice-max-usd"]) : null,
    maxTokens: v["max-tokens"] !== undefined ? Number(v["max-tokens"]) : null,
    parallel: Number(v.parallel),
    mutate: Boolean(v.mutate),
    modelSmall: v["model-small"] ?? null,
    model: primaryDefaultModel,
    modelLarge: v["model-large"] ?? null,
    escalateModel: v["escalate-model"] ?? null,
    contextMap: !v["no-context-map"],
    allowNoCheck: Boolean(v["allow-no-check"]),
    allowMetaEdits: Boolean(v["allow-meta-edits"]),
    allowDirty: Boolean(v["allow-dirty"]),
    allowTools: v["allow-tool"],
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
    const tokPart = result.tokensSpent ? `, tokens: ${result.tokensSpent}` : "";
    process.stdout.write(`bieber-forge factory-loop: ${result.outcome} (spent $${result.spent.toFixed(2)}${tokPart}, runs: ${result.runs.length})\n`);
    for (const w of result.warnings ?? []) process.stdout.write(`Warning: ${w}\n`);
    if (result.worktreeBranch) {
      process.stdout.write(`Worktree: ${result.worktreeDir} (branch: ${result.worktreeBranch})\n`);
      process.stdout.write(`Inspect: git diff HEAD..${result.worktreeBranch}  |  Cleanup: git worktree remove --force "${result.worktreeDir}"\n`);
    }
    if (result.outcome === "blocked" && result.reason) process.stdout.write(`Blocker: ${result.reason}\n`);
    for (const b of result.alsoBlocked ?? []) process.stdout.write(`Also blocked: ${b.slice}: ${b.reason}\n`);
    if (LIMIT_REASONS[result.outcome] && result.reason) process.stdout.write(`Stopped: ${result.reason}\n`);
    if (result.outcome === "milestone_demo" && result.demoSummary) process.stdout.write(`PO Demo (${result.milestone}): ${result.demoSummary}\n`);
    if (result.demoBundle) process.stdout.write(`PO Demo Bundle: ${result.demoBundle}\n`);
  }
  if (["blocked", "budget_reached", "token_budget_reached", "usage_limit"].includes(result.outcome)) process.exitCode = 3;
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  runCli().catch((e) => { process.stderr.write(`bieber-forge: ${e.message}\n`); process.exit(1); });
}
