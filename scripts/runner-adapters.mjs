// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Multi-runtime CLI RunnerAdapters (Claude Code + OpenAI Codex) with structured JSON review
// verdicts and automatic quota/rate-limit failover. Zero dependencies.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WINDOWS = process.platform === "win32";

/**
 * Strict JSON Schema enforced for independent reviewer verdicts (Claude --json-schema / Codex --output-schema).
 * Every property is listed in `required` (using nullable types for optional fields) to satisfy OpenAI Structured Outputs.
 */
export const REVIEW_SCHEMA = {
  type: "object",
  required: ["verdict", "summary", "blockingFindings"],
  additionalProperties: false,
  properties: {
    verdict: { type: "string", enum: ["ready", "not_ready"] },
    summary: { type: "string" },
    blockingFindings: {
      type: "array",
      items: {
        type: "object",
        required: ["dimension", "file", "message"],
        additionalProperties: false,
        properties: {
          dimension: { type: "string", enum: ["goal", "safety", "architecture", "ui", "proof"] },
          file: { type: ["string", "null"] },
          message: { type: "string" },
        },
      },
    },
  },
};

const QUOTA_PATTERNS = /rate[_\s-]*limit|quota[_\s-]*exceeded|insufficient[_\s-]*quota|usage[_\s-]*limit|hit your.*limit|overloaded[_\s-]*error|\b429\b|too many requests|capacity exhausted/i;

/** Returns true when a runner error string indicates quota/rate-limit/capacity exhaustion. */
export function isQuotaError(errorText) {
  return Boolean(errorText && QUOTA_PATTERNS.test(String(errorText)));
}

/** Picks the executable Windows binary from `where` output, skipping extensionless POSIX npm shims and .ps1. */
export function pickWindowsBin(lines, fallback) {
  const clean = (lines ?? []).map((l) => l.trim()).filter(Boolean);
  const exe = clean.find((l) => /\.(exe|com)$/i.test(l));
  if (exe) return { bin: exe, useShell: false };
  const cmd = clean.find((l) => /\.(cmd|bat)$/i.test(l));
  if (cmd) return { bin: cmd, useShell: true };
  return { bin: fallback, useShell: false };
}

/** Unwraps standard `.cmd` shims (`%dp0%` or `%~dp0` pointing to `.js`/`.mjs`/`.cjs` or `.exe`) so `cmd.exe` is bypassed completely on Windows. */
export function unwrapNpmCmdShim(cmdPath) {
  try {
    const body = fs.readFileSync(cmdPath, "utf8");
    const dir = path.dirname(cmdPath);
    const jsMatch = body.match(/"%(?:~?dp0)%?\\([^"\r\n]+\.(?:js|mjs|cjs))"\s+%\*/i);
    if (jsMatch) {
      const script = path.resolve(dir, ...jsMatch[1].split(/[\\/]/));
      if (fs.existsSync(script)) return { bin: process.execPath, prefixArgs: [script] };
    }
    const exeMatch = body.match(/"%(?:~?dp0)%?\\([^"\r\n]+\.(?:exe|com))"\s+%\*/i);
    if (exeMatch) {
      const exe = path.resolve(dir, ...exeMatch[1].split(/[\\/]/));
      if (fs.existsSync(exe)) return { bin: exe, prefixArgs: [] };
    }
    return null;
  } catch { return null; }
}

function resolveBin(envVar, defaultName) {
  const bin = process.env[envVar] || defaultName;
  if (!WINDOWS) return { bin, useShell: false, prefixArgs: [] };
  let picked;
  if (/\.(cmd|bat)$/i.test(bin)) picked = { bin, useShell: true };
  else if (path.isAbsolute(bin) || bin.includes("\\") || bin.includes("/")) picked = { bin, useShell: false };
  else {
    const where = spawnSync("where", [bin], { encoding: "utf8", windowsHide: true });
    picked = where.status === 0 ? pickWindowsBin(where.stdout.split(/\r?\n/), bin) : { bin, useShell: false };
  }
  if (picked.useShell) {
    const unwrapped = unwrapNpmCmdShim(picked.bin);
    if (unwrapped) return { bin: unwrapped.bin, useShell: false, prefixArgs: unwrapped.prefixArgs };
  }
  return { ...picked, prefixArgs: [] };
}

/** Safely escapes a single argument for cmd.exe when a non-npm `.cmd`/`.bat` shim must run via shell. */
export function escapeCmdArg(arg) {
  const s = String(arg);
  if (!s) return '""';
  let crt = s;
  if (/[\s"]/.test(s)) {
    crt = `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`;
  }
  return crt.replace(/([()%!^"<>&|;,])/g, "^$1");
}

/** Builds a cmd.exe command line with a properly double-quoted executable path (never caret-escaped quotes on bin). */
export function buildCmdShellLine(bin, args) {
  const quotedBin = /[\s&()^;=!,]/.test(bin) ? `"${bin.replace(/"/g, "")}"` : bin;
  return [quotedBin, ...args.map(escapeCmdArg)].join(" ");
}

function killTree(pid, sig) {
  if (!pid) return;
  if (WINDOWS) spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
  else try { process.kill(-pid, sig); } catch { /* gone */ }
}

function spawnBinAsync({ bin, useShell, prefixArgs = [] }, args, { cwd, input, env, timeout = 1800000, maxBuffer = 1 << 27, signal = null } = {}) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ status: null, stdout: "", stderr: "", error: new Error("aborted"), aborted: true });
      return;
    }
    const fullArgs = [...prefixArgs, ...args];
    const spawnOpts = {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      detached: !WINDOWS,
      windowsHide: true,
      env,
    };
    const child = useShell
      ? spawn(buildCmdShellLine(bin, fullArgs), { ...spawnOpts, shell: true })
      : spawn(bin, fullArgs, spawnOpts);

    let stdout = "";
    let stderr = "";
    let settled = false;
    let aborted = false;
    let errObj = null;

    const finish = (status) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve({ status, stdout, stderr, error: errObj, aborted });
    };

    const terminate = (reason, isAbort) => {
      if (isAbort) aborted = true;
      if (!errObj) errObj = new Error(reason);
      killTree(child.pid, "SIGTERM");
      setTimeout(() => {
        if (!settled) killTree(child.pid, "SIGKILL");
      }, 1200).unref();
      // Hard settle guard in case a detached grandchild keeps stdio pipes open after SIGKILL.
      setTimeout(() => {
        if (!settled) {
          try { child.stdout?.destroy(); child.stderr?.destroy(); } catch { /* ignore */ }
          finish(null);
        }
      }, 3200).unref();
    };

    const onAbort = () => terminate("aborted", true);
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    const timer = timeout > 0 ? setTimeout(() => terminate(`timed out after ${timeout}ms`, false), timeout) : null;

    child.stdout.on("data", (chunk) => {
      if (stdout.length < maxBuffer) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < maxBuffer) stderr += chunk.toString("utf8");
    });
    child.on("error", (e) => {
      if (!errObj) errObj = e;
      finish(null);
    });
    child.on("close", (code) => finish(code));

    try {
      child.stdin.on("error", () => { /* child exited before reading stdin */ });
      if (input !== undefined && input !== null) child.stdin.end(input, "utf8");
      else child.stdin.end();
    } catch { /* ignore */ }
  });
}

/** Parses `claude -p --output-format json` spawn output while preserving cost on error exits. */
export function parseClaudeResult(r, seconds) {
  let parsed = null;
  try { if (r.stdout?.trim()) parsed = JSON.parse(r.stdout); } catch { /* non-JSON output */ }
  const usd = Number.isFinite(parsed?.total_cost_usd) ? parsed.total_cost_usd : 0;
  if (r.error || r.status !== 0) {
    return {
      usd,
      seconds,
      text: String(parsed?.result ?? ""),
      structuredOutput: parsed?.structured_output ?? null,
      error: (r.error?.message || parsed?.result || parsed?.subtype || r.stderr || r.stdout || "claude failed").slice(0, 400),
    };
  }
  if (!parsed) return { usd: 0, seconds, text: "", structuredOutput: null, error: "invalid claude JSON output" };
  return {
    usd,
    seconds,
    text: String(parsed.result ?? ""),
    structuredOutput: parsed.structured_output ?? null,
    error: parsed.is_error ? (String(parsed.result || "").trim() || parsed.subtype || "claude session error") : null,
  };
}

/** Parses `codex exec --json` JSONL events plus optional `-o` last-message file. */
export function parseCodexJsonl(stdout, lastMessageText, r, seconds) {
  const tokens = { input: 0, cachedInput: 0, output: 0 };
  let streamText = "";
  let eventError = null;
  for (const raw of String(stdout ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || !line.startsWith("{")) continue;
    let ev;
    try { ev = JSON.parse(line); } catch { continue; }
    if (ev.type === "error" || ev.type === "turn.failed") {
      const rawErr = ev.message ?? ev.error?.message ?? ev.error ?? "codex execution error";
      eventError = typeof rawErr === "string" ? rawErr : JSON.stringify(rawErr);
    }
    if (ev.type === "item.completed" && ev.item?.type === "agent_message" && typeof ev.item.text === "string") {
      streamText = ev.item.text; // keep the LAST agent_message
    }
    const u = ev.usage ?? ev.turn?.usage;
    if (u && typeof u === "object") {
      tokens.input += Number(u.input_tokens) || 0;
      tokens.cachedInput += Number(u.cached_input_tokens) || 0;
      tokens.output += Number(u.output_tokens) || 0;
    }
  }
  const lastText = (lastMessageText ?? "").trim() || streamText.trim();
  const errMsg = r.error?.message || eventError || (r.status !== 0 ? (r.stderr || lastText || "codex failed") : null);
  return {
    usd: 0,
    seconds,
    tokens,
    text: lastText,
    error: errMsg ? String(errMsg).slice(0, 400) : null,
  };
}

/** Validates structured JSON review output first; falls back to strict anchored text line only if structured output is null. */
export function parseReviewVerdict(structuredOutput, rawText) {
  if (structuredOutput !== null && structuredOutput !== undefined) {
    if (typeof structuredOutput !== "object" || !["ready", "not_ready"].includes(structuredOutput.verdict)) {
      return { ready: false, findings: "Reviewer returned malformed structured verdict" };
    }
    const rawFindings = Array.isArray(structuredOutput.blockingFindings) ? structuredOutput.blockingFindings : [];
    const items = rawFindings
      .filter((f) => f && typeof f === "object")
      .map((f) => `- [${f.dimension || "review"}]${f.file ? ` ${f.file}:` : ""} ${String(f.message || "unspecified blocking finding").trim()}`);
    if (structuredOutput.verdict === "ready" && !rawFindings.length) return { ready: true, findings: "" };
    const header = structuredOutput.summary ? `${structuredOutput.summary}\n` : "";
    return { ready: false, findings: `${header}${items.join("\n")}`.trim() || "Reviewer reported not_ready" };
  }
  const text = String(rawText ?? "").trim();
  if (!text) return { ready: false, findings: "Reviewer returned empty output" };
  if (text.startsWith("{")) {
    try {
      const maybe = JSON.parse(text);
      if (maybe && typeof maybe === "object" && "verdict" in maybe) return parseReviewVerdict(maybe, "");
    } catch { /* fall through to text check */ }
  }
  const lastLine = (text.split(/\r?\n/).at(-1) ?? "").replace(/[`*]/g, "").trim();
  const ready = /^ready[.!]?$/i.test(lastLine);
  return { ready, findings: ready ? "" : text.slice(-2000) };
}

const buildReviewerPrompt = ({ slice, baseCommit }) => [
  `Review finished Slice ${slice.id} (${slice.goal}) independently against ${baseCommit || "HEAD~1"} using bieber-forge:reviewer 5-dimension criteria (goal, safety, architecture, ui, proof).`,
  "Do not modify any files.",
  'Return JSON matching the required schema with verdict "ready" or "not_ready", a short summary, and blockingFindings (use null for file when a finding is not file-specific).',
].join("\n\n");

/** Claude Code CLI RunnerAdapter (supports --json-schema for structured reviews). */
export function createClaudeAdapter({ model = "sonnet", reviewerModel = "opus", permissionMode = "acceptEdits", pluginDir = PLUGIN_ROOT, timeoutMs = 1800000 } = {}) {
  const invoke = async (cwd, prompt, targetModel, maxUsd, modeFlag, jsonSchema = null, signal = null) => {
    const started = Date.now();
    const resolved = resolveBin("CLAUDE_BIN", "claude");
    const env = { ...process.env, CLAUDE_PROJECT_DIR: cwd };
    delete env.CLAUDECODE;
    const args = [
      "-p",
      "--output-format", "json",
      "--model", targetModel,
      "--max-budget-usd", String(maxUsd),
      "--permission-mode", modeFlag,
      "--plugin-dir", pluginDir,
    ];
    if (jsonSchema) args.push("--json-schema", JSON.stringify(jsonSchema));
    const r = await spawnBinAsync(resolved, args, {
      cwd, input: prompt, timeout: timeoutMs, maxBuffer: 1 << 27, env, signal,
    });
    if (r.aborted) return { runtime: "claude", usd: 0, seconds: (Date.now() - started) / 1000, text: "", structuredOutput: null, error: "aborted", aborted: true };
    return { runtime: "claude", ...parseClaudeResult(r, (Date.now() - started) / 1000) };
  };

  return {
    name: "claude",
    runSlice: ({ dir, prompt, maxUsd, signal }) => invoke(dir, prompt, model, maxUsd, permissionMode, null, signal),
    runReviewer: async ({ dir, slice, baseCommit, maxUsd, signal }) => {
      const res = await invoke(dir, buildReviewerPrompt({ slice, baseCommit }), reviewerModel, maxUsd, "plan", REVIEW_SCHEMA, signal);
      if (res.aborted) return { runtime: "claude", ready: false, findings: "aborted", usd: 0, seconds: res.seconds, error: "aborted", aborted: true };
      if (res.error) return { runtime: "claude", ready: false, findings: res.error, usd: res.usd, seconds: res.seconds, error: res.error };
      const verdict = parseReviewVerdict(res.structuredOutput, res.text);
      return { runtime: "claude", ...verdict, usd: res.usd, seconds: res.seconds, error: null };
    },
  };
}

/** OpenAI Codex CLI RunnerAdapter (`codex exec - --sandbox ... --json --output-schema`). */
export function createCodexAdapter({ model = null, reviewerModel = null, sandbox = "workspace-write", timeoutMs = 1800000 } = {}) {
  const invoke = async (cwd, prompt, targetModel, sandboxMode, schema = null, signal = null) => {
    const started = Date.now();
    const resolved = resolveBin("CODEX_BIN", "codex");
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-codex-"));
    const outPath = path.join(tmpDir, "last-message.txt");
    const schemaPath = schema ? path.join(tmpDir, "schema.json") : null;
    try {
      if (schemaPath) fs.writeFileSync(schemaPath, JSON.stringify(schema));
      const args = [
        "exec", "-",
        "--sandbox", sandboxMode,
        "--color", "never",
        "--ephemeral",
        "--json",
        "-C", cwd,
        "-o", outPath,
      ];
      if (targetModel) args.push("-m", targetModel);
      if (schemaPath) args.push("--output-schema", schemaPath);
      const r = await spawnBinAsync(resolved, args, {
        cwd, input: prompt, timeout: timeoutMs, maxBuffer: 1 << 27, signal,
        env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
      });
      if (r.aborted) return { runtime: "codex", usd: 0, seconds: (Date.now() - started) / 1000, text: "", error: "aborted", aborted: true };
      const lastMsg = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf8") : "";
      return { runtime: "codex", ...parseCodexJsonl(r.stdout, lastMsg, r, (Date.now() - started) / 1000) };
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* best-effort */ }
    }
  };

  return {
    name: "codex",
    runSlice: ({ dir, prompt, signal }) => invoke(dir, prompt, model, sandbox, null, signal),
    runReviewer: async ({ dir, slice, baseCommit, signal }) => {
      const res = await invoke(dir, buildReviewerPrompt({ slice, baseCommit }), reviewerModel || model, "read-only", REVIEW_SCHEMA, signal);
      if (res.aborted) return { runtime: "codex", ready: false, findings: "aborted", usd: 0, seconds: res.seconds, error: "aborted", aborted: true };
      if (res.error) return { runtime: "codex", ready: false, findings: res.error, usd: res.usd, seconds: res.seconds, tokens: res.tokens, error: res.error };
      let structured = null;
      try { if (res.text.trim().startsWith("{")) structured = JSON.parse(res.text); } catch { /* fallback to parser */ }
      const verdict = parseReviewVerdict(structured, res.text);
      return { runtime: "codex", ...verdict, usd: res.usd, seconds: res.seconds, tokens: res.tokens, error: null };
    },
  };
}

/** Wraps primary + optional fallback adapter (plus cross-model reviewer) with automatic quota failover. */
export function createFailoverAdapter({ primary, fallback = null, reviewerPrimary = null, reviewerFallback = undefined }) {
  const revPrimary = reviewerPrimary || primary;
  const sameAsPrimary = revPrimary === primary || (Boolean(revPrimary?.name) && revPrimary.name === primary?.name);
  const revFallback = reviewerFallback !== undefined
    ? reviewerFallback
    : (fallback ? (sameAsPrimary ? fallback : primary) : null);

  return {
    name: primary.name || "primary",
    async runSlice(ctx) {
      const first = await primary.runSlice(ctx);
      if (first?.aborted || ctx?.signal?.aborted || !first?.error || !fallback || !isQuotaError(first.error)) {
        return { runtime: first?.runtime || primary.name || "primary", ...first };
      }
      const second = await fallback.runSlice(ctx);
      return {
        ...second,
        usd: (first.usd ?? 0) + (second?.usd ?? 0),
        seconds: (first.seconds ?? 0) + (second?.seconds ?? 0),
        runtime: second?.runtime || fallback.name || "fallback",
        failoverFrom: first.runtime || primary.name || "primary",
        failoverTo: second?.runtime || fallback.name || "fallback",
        primaryError: first.error,
      };
    },
    async runReviewer(ctx) {
      const first = await revPrimary.runReviewer(ctx);
      if (first?.aborted || ctx?.signal?.aborted || !first?.error || !revFallback || !isQuotaError(first.error)) {
        return { runtime: first?.runtime || revPrimary.name || "primary", ...first };
      }
      const second = await revFallback.runReviewer(ctx);
      return {
        ...second,
        usd: (first.usd ?? 0) + (second?.usd ?? 0),
        seconds: (first.seconds ?? 0) + (second?.seconds ?? 0),
        runtime: second?.runtime || revFallback.name || "fallback",
        failoverFrom: first.runtime || revPrimary.name || "primary",
        failoverTo: second?.runtime || revFallback.name || "fallback",
        primaryError: first.error,
      };
    },
  };
}
