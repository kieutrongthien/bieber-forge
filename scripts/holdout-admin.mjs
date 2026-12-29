// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Plugin-side PO holdout administration & debugging utility (never copied into target projects).
// Resolves the project's holdout directory (`--print-dir`) or runs scenarios with raw failure
// output revealed for Product Owner authoring and debugging.
//
//   node scripts/holdout-admin.mjs --dir <project> --print-dir
//   node scripts/holdout-admin.mjs --dir <project> [--slice S1.1 | --milestone M1 | --all] [--json]
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { holdoutDir, locate, readConfig, windows } from "../templates/hooks/forge-common.mjs";

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };

async function execScenario(line, cwd, holdoutPath, limitSeconds) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-holdout-admin-"));
  const files = ["out", "err"].map((n) => path.join(dir, n));
  const handles = files.map((f) => fs.openSync(f, "w"));
  const childEnv = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", FORGE_HOLDOUT_DIR: holdoutPath };
  delete childEnv.NODE_TEST_CONTEXT;
  const child = spawn(line, {
    cwd,
    shell: true,
    stdio: ["ignore", ...handles],
    detached: !windows,
    windowsHide: true,
    env: childEnv,
  });
  const kill = (signal) => {
    if (!child.pid) return;
    if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    else try { process.kill(-child.pid, signal); } catch { /* gone */ }
  };
  const clean = () => {
    for (const h of handles) { try { fs.closeSync(h); } catch { /* closed */ } }
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* best-effort */ }
  };
  const onSigInt = () => { kill("SIGTERM"); clean(); process.exit(130); };
  const onSigTerm = () => { kill("SIGTERM"); clean(); process.exit(143); };
  process.once("SIGINT", onSigInt);
  process.once("SIGTERM", onSigTerm);
  const readTail = (file, maxBytes = 4000) => {
    let fd;
    try {
      fd = fs.openSync(file, "r");
      const size = fs.fstatSync(fd).size;
      if (!size) return "";
      const len = Math.min(size, maxBytes);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      let start = 0;
      while (start < buf.length && (buf[start] & 0xc0) === 0x80) start++;
      return buf.subarray(start).toString("utf8").trim();
    } catch { return ""; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
  };
  try {
    const exit = new Promise((resolve) => { child.on("error", () => resolve(127)); child.on("exit", (code) => resolve(code ?? 1)); });
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve("late"), Math.max(1, limitSeconds) * 1000); });
    let code = await Promise.race([exit, late]);
    clearTimeout(timer);
    const timedOut = code === "late";
    if (timedOut) {
      kill("SIGTERM");
      await Promise.race([exit, new Promise((r) => setTimeout(r, 2000))]);
      kill("SIGKILL");
      code = 1;
    }
    const output = files.map((f) => readTail(f, 4000)).filter(Boolean).join("\n").slice(-4000);
    return { code, timedOut, output };
  } finally {
    process.off("SIGINT", onSigInt);
    process.off("SIGTERM", onSigTerm);
    clean();
  }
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
  const lines = [`Holdout scenarios (PO revealed): ${payload.passed}/${payload.total} passed`];
  for (const r of payload.results.filter((x) => !x.passed)) {
    lines.push(`- FAIL ${r.id}${r.req ? ` (${r.req})` : ""}: ${r.symptom}`);
    if (r.output) lines.push(`  Output: ${r.output}`);
  }
  process.stdout.write(`${lines.join("\n")}\n`);
}

let v;
try {
  ({ values: v } = parseArgs({ options: {
    dir: { type: "string", default: "." }, slice: { type: "string" }, milestone: { type: "string" },
    all: { type: "boolean" }, json: { type: "boolean" }, "print-dir": { type: "boolean" },
  } }));
} catch (e) {
  process.stderr.write(`bieber-forge: ${e.message}\n`);
  process.exit(1);
}

const root = real(path.resolve(v.dir));
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  emit({ status: "error", error: `project directory does not exist: ${root}` }, v.json);
  process.exit(1);
}
const place = locate(root);
const config = readConfig(root);
if (config?.error) {
  emit({ status: "error", error: `cannot read forge config: ${config.error}` }, v.json);
  process.exit(1);
}
const hDir = holdoutDir(root, place, config);

if (v["print-dir"]) {
  if (!hDir) {
    emit({ status: "error", error: "holdouts are disabled in forge.json" }, v.json);
    process.exit(1);
  }
  if (v.json) process.stdout.write(`${JSON.stringify({ dir: hDir }, null, 2)}\n`);
  else process.stdout.write(`${hDir}\n`);
  process.exit(0);
}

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
const isUnscoped = (s) => !s?.slice && !s?.milestone;
const selected = manifest.scenarios
  .filter((s) => s && typeof s === "object")
  .filter((s) => v.all ? true : ((v.slice || v.milestone) ? (isUnscoped(s) || (match(s.slice, v.slice) && match(s.milestone, v.milestone))) : true));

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
  results.push({
    id: s.id ?? "?",
    req: s.req ?? null,
    passed,
    ...(passed ? {} : { symptom: res.timedOut ? `${s.symptomOnFail || "Holdout scenario failed"} (timed out)` : (s.symptomOnFail || "Holdout scenario failed") }),
    ...(!passed ? { output: res.output } : {}),
  });
}

const passedCount = results.filter((r) => r.passed).length;
const failedCount = results.length - passedCount;
emit({ status: failedCount ? "fail" : "pass", total: results.length, passed: passedCount, failed: failedCount, results }, v.json);
process.exit(failedCount ? 2 : 0);
