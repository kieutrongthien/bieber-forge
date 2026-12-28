// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Blind PO holdout scenario runner. In default blind mode, prints ONLY symptomOnFail and never
// leaks holdout script source, raw stdout/stderr, or holdout paths. Pass --reveal for PO debugging.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import * as common from "./forge-common.mjs";

const { locate, projectRoot, readConfig, windows } = common;

function resolveHoldoutDir(root, place, config) {
  if (typeof common.holdoutDir === "function") return common.holdoutDir(root, place, config);
  const h = config?.holdout;
  if (h === false) return null;
  if (h?.mode === "repo") return path.resolve(root, h.dir || ".forge-holdouts");
  if (h?.mode === "external" && h.dir) return path.resolve(h.dir);
  const rel = place ? path.relative(place.top, root).split(path.sep).join("/") : "";
  const identity = place ? `${place.common}::${rel}` : root;
  const baseName = path.basename(place ? (rel ? root : path.dirname(place.common)) : root).replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "project";
  const id = h?.projectId || `${baseName}-${crypto.createHash("sha1").update(identity).digest("hex").slice(0, 8)}`;
  const home = process.env.BIEBER_FORGE_HOLDOUT_HOME || path.join(os.homedir(), ".bieber-forge", "holdouts");
  return path.join(home, id);
}

function inferRoot() {
  if (process.env.CLAUDE_PROJECT_DIR) return projectRoot(process.cwd());
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  if (path.basename(scriptDir) === "hooks" && path.basename(path.dirname(scriptDir)) === ".claude") {
    return path.resolve(scriptDir, "../..");
  }
  return projectRoot(process.cwd());
}

async function execScenario(line, cwd, holdoutPath, limitSeconds) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-holdout-"));
  const files = ["out", "err"].map((n) => path.join(dir, n));
  const handles = files.map((f) => fs.openSync(f, "w"));
  const child = spawn(line, {
    cwd,
    shell: true,
    stdio: ["ignore", ...handles],
    detached: !windows,
    windowsHide: true,
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", FORGE_HOLDOUT_DIR: holdoutPath },
  });
  const kill = (signal) => {
    if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    else try { process.kill(-child.pid, signal); } catch { /* already gone */ }
  };
  const clean = () => { try { handles.forEach((h) => fs.closeSync(h)); } catch { /* closed */ } fs.rmSync(dir, { recursive: true, force: true }); };
  const exit = new Promise((resolve) => { child.on("error", () => resolve(127)); child.on("exit", (code) => resolve(code ?? 1)); });
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve("late"), limitSeconds * 1000); });
  let code = await Promise.race([exit, late]);
  clearTimeout(timer);
  const timedOut = code === "late";
  if (timedOut) {
    kill("SIGTERM");
    await Promise.race([exit, new Promise((r) => setTimeout(r, 2000))]);
    kill("SIGKILL");
    code = 1;
  }
  const output = files.map((f) => {
    try { return fs.readFileSync(f, "utf8").slice(-4000).trim(); } catch { return ""; }
  }).filter(Boolean).join("\n");
  clean();
  return { code, timedOut, output };
}

function emit(payload, asJson) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }
  if (payload.status === "empty") {
    process.stdout.write("bieber-forge: no holdout scenarios matched.\n");
    return;
  }
  if (payload.status === "error") {
    process.stderr.write(`bieber-forge: ${payload.error}\n`);
    return;
  }
  const lines = [`Holdout scenarios: ${payload.passed}/${payload.total} passed`];
  for (const r of payload.results.filter((x) => !x.passed)) {
    lines.push(`- FAIL ${r.id}${r.req ? ` (${r.req})` : ""}: ${r.symptom}`);
    if (r.output) lines.push(`  Output: ${r.output}`);
  }
  process.stdout.write(`${lines.join("\n")}\n`);
}

const { values: v } = parseArgs({ options: {
  slice: { type: "string" }, milestone: { type: "string" }, all: { type: "boolean" },
  json: { type: "boolean" }, reveal: { type: "boolean" },
} });

const root = inferRoot();
const place = locate(root);
const config = readConfig(root);
const hDir = resolveHoldoutDir(root, place, config);
const manifestPath = hDir ? path.join(hDir, "manifest.json") : null;

if (!manifestPath || !fs.existsSync(manifestPath)) {
  emit({ status: "empty", total: 0, passed: 0, failed: 0, results: [] }, v.json);
  process.exit(0);
}

let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8").replace(/^\uFEFF/, ""));
  if (!Array.isArray(manifest?.scenarios)) throw new Error("manifest.json must contain a scenarios array");
} catch (e) {
  emit({ status: "error", error: `invalid holdout manifest: ${e.message}` }, v.json);
  process.exit(1);
}

const match = (a, b) => !b || (a ?? "").toLowerCase() === b.toLowerCase();
const selected = v.all
  ? manifest.scenarios
  : manifest.scenarios.filter((s) => match(s.slice, v.slice) && match(s.milestone, v.milestone));

if (!selected.length) {
  emit({ status: "empty", total: 0, passed: 0, failed: 0, results: [] }, v.json);
  process.exit(0);
}

const results = [];
for (const s of selected) {
  const cmd = (windows && s.windows) || s.command;
  if (!cmd) {
    results.push({ id: s.id ?? "?", req: s.req ?? null, passed: false, symptom: "Holdout scenario is missing a command" });
    continue;
  }
  const res = await execScenario(cmd, root, hDir, Number(s.timeoutSeconds) || 60);
  const passed = res.code === 0 && !res.timedOut;
  const entry = {
    id: s.id ?? "?",
    req: s.req ?? null,
    passed,
    ...(passed ? {} : { symptom: res.timedOut ? `${s.symptomOnFail || "Holdout scenario failed"} (timed out)` : (s.symptomOnFail || "Holdout scenario failed") }),
    ...(!passed && v.reveal ? { output: res.output } : {}),
  };
  results.push(entry);
}

const passedCount = results.filter((r) => r.passed).length;
const failedCount = results.length - passedCount;
const payload = { status: failedCount ? "fail" : "pass", total: results.length, passed: passedCount, failed: failedCount, results };
emit(payload, v.json);
process.exit(failedCount ? 2 : 0);
