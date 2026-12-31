// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Multi-runtime CLI RunnerAdapters (Claude Code + OpenAI Codex + Gemini CLI) with structured
// JSON review verdicts and multi-hop automatic quota/rate-limit failover. Zero dependencies.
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

const QUOTA_PATTERNS = /rate[_\s-]*limit|quota[_\s-]*exceeded|insufficient[_\s-]*quota|usage[_\s-]*limit|hit your.*limit|overloaded[_\s-]*error|resource[_\s-]*exhausted|\b429\b|too many requests|capacity exhausted/i;

/** Returns true when a runner error string indicates quota/rate-limit/capacity exhaustion. */
export function isQuotaError(errorText) {
  return Boolean(errorText && QUOTA_PATTERNS.test(String(errorText)));
}

/**
 * Returns true when the account has no usage left. Unlike a short rate limit, another try at once cannot work.
 * A real message: "You've hit your monthly spend limit · raise it at ... · your 5-hour limit resets 3pm".
 */
export function isUsageLimitError(errorText) {
  return /hit your (?!rate)[^\n]{0,40}\blimit|(?:usage|spend|spending)[_\s-]*limit|insufficient[_\s-]*quota|credit balance/i.test(String(errorText ?? ""));
}

/** Returns true when a session ended because it used up the money it was given. */
export function isBudgetError(errorText) {
  return /max[_\s-]*budget/i.test(String(errorText ?? ""));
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
    let timedOut = false;
    let errObj = null;

    const finish = (status) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve({ status, stdout, stderr, error: errObj, aborted, timedOut });
    };

    const terminate = (reason, isAbort) => {
      if (isAbort) aborted = true;
      else timedOut = true;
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
  const u = parsed?.usage;
  const cachedInput = Number(u?.cache_read_input_tokens) || 0;
  const cacheCreationInput = Number(u?.cache_creation_input_tokens) || 0;
  const tokens = (u && typeof u === "object")
    ? {
      input: (Number(u.input_tokens) || 0) + cachedInput + cacheCreationInput,
      cachedInput,
      cacheCreationInput,
      output: Number(u.output_tokens) || 0,
    }
    : null;
  // An untrusted folder silently loses the project's own allow rules. Say so.
  const ignoredRules = String(r.stderr ?? "").split(/\r?\n/).find((l) => /Ignoring \d+ permissions\./.test(l));
  const timedOutMeta = { ...(r.timedOut ? { timedOut: true } : {}), ...(ignoredRules ? { warning: ignoredRules.trim().slice(0, 300) } : {}) };
  if (r.error || r.status !== 0) {
    return {
      usd,
      seconds,
      ...(tokens ? { tokens } : {}),
      ...timedOutMeta,
      text: String(parsed?.result ?? ""),
      structuredOutput: parsed?.structured_output ?? null,
      error: (r.error?.message || parsed?.result || parsed?.subtype || r.stderr || r.stdout || "claude failed").slice(0, 400),
    };
  }
  if (!parsed) return { usd: 0, seconds, ...timedOutMeta, text: "", structuredOutput: null, error: "invalid claude JSON output" };
  return {
    usd,
    seconds,
    ...(tokens ? { tokens } : {}),
    ...timedOutMeta,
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
    ...(r.timedOut ? { timedOut: true } : {}),
    text: lastText,
    error: errMsg ? String(errMsg).slice(0, 400) : null,
  };
}

const isPlainObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

function parseTrailingJson(stdout) {
  const raw = String(stdout ?? "").trim();
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (isPlainObject(v)) return v;
  } catch { /* scan for trailing JSON object */ }
  const lines = raw.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const candidate = lines.slice(i).join("\n").trim();
    if (!candidate.startsWith("{")) continue;
    try {
      const v = JSON.parse(candidate);
      if (isPlainObject(v)) return v;
    } catch { /* keep scanning upward */ }
  }
  return null;
}

function capErrorText(raw, limit = 400) {
  const s = String(raw ?? "").trim();
  if (s.length <= limit) return s;
  const head = 180;
  const tail = Math.max(40, limit - head - 5);
  return `${s.slice(0, head)} ... ${s.slice(-tail)}`;
}

/** Parses `gemini -p "" --output-format json` stdout (supports both flat `stats` and nested `stats.models` shapes). */
export function parseGeminiJson(stdout, r, seconds) {
  const parsed = parseTrailingJson(stdout);
  const tokens = { input: 0, cachedInput: 0, output: 0 };
  const st = parsed?.stats;
  if (st && typeof st === "object") {
    if (st.models && typeof st.models === "object") {
      for (const m of Object.values(st.models)) {
        const t = m?.tokens;
        if (!t || typeof t !== "object") continue;
        tokens.input += Number(t.prompt ?? t.input ?? 0) || 0;
        tokens.cachedInput += Number(t.cached ?? t.cachedInput ?? 0) || 0;
        tokens.output += (Number(t.candidates ?? t.output ?? 0) || 0) + (Number(t.thoughts ?? 0) || 0);
      }
    } else {
      tokens.input = Number(st.promptTokens ?? st.inputTokens ?? 0) || 0;
      tokens.cachedInput = Number(st.cachedTokens ?? st.cachedInputTokens ?? 0) || 0;
      tokens.output = (Number(st.responseTokens ?? st.outputTokens ?? 0) || 0) + (Number(st.thoughtsTokens ?? 0) || 0);
    }
  }
  const text = String(parsed?.response ?? "");
  const parsedErr = parsed?.error
    ? (typeof parsed.error === "string"
      ? parsed.error
      : ([parsed.error.status, parsed.error.code, parsed.error.message].filter((x) => x !== undefined && x !== null && String(x).trim() !== "").join(": ")
        || JSON.stringify(parsed.error)))
    : null;
  let nonZeroErr = null;
  if (r.status !== 0) {
    const parts = [...new Set([String(r.stderr ?? "").trim(), (text || String(stdout ?? "")).trim()].filter(Boolean))];
    nonZeroErr = parts.join("\n") || "gemini failed";
  }
  const errMsg = r.error?.message || parsedErr || nonZeroErr || (!parsed ? "invalid gemini JSON output" : null);
  return {
    usd: 0,
    seconds,
    tokens,
    ...(r.timedOut ? { timedOut: true } : {}),
    text,
    error: errMsg ? capErrorText(errMsg, 400) : null,
  };
}

function stripJsonFence(raw) {
  const s = String(raw ?? "").trim();
  const blocks = [...s.matchAll(/```([^\n`]*)\r?\n([\s\S]*?)\r?\n```/gi)];
  if (!blocks.length) return s;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const tag = blocks[i][1].trim().toLowerCase();
    const body = blocks[i][2].trim();
    if (tag === "json" || body.startsWith("{")) return body;
  }
  return blocks.at(-1)[2].trim();
}

export function truncateUtf8Bytes(text, maxBytes) {
  const cap = Math.max(0, Number.isFinite(maxBytes) ? Math.floor(maxBytes) : 0);
  const buf = Buffer.from(String(text ?? ""), "utf8");
  if (buf.length <= cap) return String(text ?? "");
  let end = cap;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end--;
  let sliced = buf.subarray(0, end).toString("utf8");
  const lastNl = sliced.lastIndexOf("\n");
  if (lastNl > Math.floor(sliced.length * 0.6)) sliced = sliced.slice(0, lastNl);
  return `${sliced}\n... [diff truncated at ${cap} bytes]`;
}

const SENSITIVE_DIFF_RE = [
  /(?:^|\/)(?:node_modules|\.git|dist|build|\.next|vendor|target)\//i,
  /(?:^|\/)\.claude\/HANDOFF\.md$/i,
  /(?:^|\/)\.env(?!\.(?:example|sample|template|dist)$)(?:\..+)?$/i,
  /(?:^|\/)(?:id_(?:rsa|ed25519|ecdsa|dsa)|\.(?:npmrc|pypirc|netrc))$/i,
  /\.(?:pem|key|p12|pfx)$/i,
  /(?:^|\/)\.forge-holdouts(?:\/|$)/i,
];

function readRepoHoldoutDir(cwd) {
  for (const name of ["forge.local.json", "forge.json"]) {
    const p = path.join(cwd, ".claude", name);
    if (!fs.existsSync(p)) continue;
    try {
      const cfg = JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
      if (cfg?.holdout?.mode === "repo" && typeof cfg.holdout.dir === "string" && cfg.holdout.dir.trim()) {
        return cfg.holdout.dir.trim().replace(/\\/g, "/").replace(/^\.\/+|\/+$/g, "");
      }
    } catch { /* ignore invalid config */ }
  }
  return null;
}

function isExcludedDiffPath(rel, repoHoldoutDir) {
  const norm = String(rel ?? "").replace(/\\/g, "/").replace(/^\.\/+/, "");
  if (!norm) return true;
  if (SENSITIVE_DIFF_RE.some((re) => re.test(norm))) return true;
  if (repoHoldoutDir && (norm === repoHoldoutDir || norm.startsWith(`${repoHoldoutDir}/`))) return true;
  return false;
}

function filterSensitiveDiffSections(diffText, repoHoldoutDir) {
  if (!diffText) return "";
  const sections = diffText.split(/(?=^diff --git )/m);
  return sections.filter((sec) => {
    const m = sec.match(/^diff --git a\/(.+?) b\/(.+?)\r?$/m);
    if (!m) return true;
    const aPath = m[1].replace(/^"|"$/g, "");
    const bPath = m[2].replace(/^"|"$/g, "");
    return !isExcludedDiffPath(aPath, repoHoldoutDir) && !isExcludedDiffPath(bPath, repoHoldoutDir);
  }).join("");
}

function diffExcludes(repoHoldoutDir) {
  const specs = [
    ".",
    ":(exclude,glob)**/node_modules/**",
    ":(exclude,glob)**/.claude/HANDOFF.md",
    ":(exclude,glob)**/.forge-holdouts/**",
    ":(exclude,glob)**/.env",
    ":(exclude,glob)**/.env.local",
    ":(exclude,glob)**/.env.production",
    ":(exclude,glob)**/*.pem",
    ":(exclude,glob)**/*.key",
    ":(exclude,glob)**/*.p12",
    ":(exclude,glob)**/*.pfx",
    ":(exclude,glob)**/id_rsa",
    ":(exclude,glob)**/id_ed25519",
    ":(exclude,glob)**/id_ecdsa",
    ":(exclude,glob)**/id_dsa",
    ":(exclude,glob)**/.npmrc",
    ":(exclude,glob)**/.pypirc",
    ":(exclude,glob)**/.netrc",
  ];
  if (repoHoldoutDir) specs.push(`:(exclude)${repoHoldoutDir}`);
  return specs;
}

function boundedGitDiff(cwd, baseCommit, maxBytes = 24576) {
  const ref = baseCommit || "HEAD~1";
  const repoHoldoutDir = readRepoHoldoutDir(cwd);
  const pathspecs = diffExcludes(repoHoldoutDir);
  const r = spawnSync("git", ["--no-optional-locks", "-c", "core.quotePath=false", "diff", "--no-color", ref, "--", ...pathspecs], {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1 << 24,
  });
  let out = "";
  if (r.error?.code === "ENOBUFS") {
    const stat = spawnSync("git", ["--no-optional-locks", "-c", "core.quotePath=false", "diff", "--stat", "--no-color", ref, "--", ...pathspecs], {
      cwd,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 1 << 20,
    });
    out = `${(stat.stdout ?? "").trim()}\n... [diff exceeded buffer; showing --stat summary]`;
  } else if (r.status === 0 && r.stdout) {
    out = filterSensitiveDiffSections(r.stdout, repoHoldoutDir);
  }

  // Include newly created (untracked) files so pre-commit plan-mode reviews see the full slice diff,
  // while strictly excluding secrets, keys, repo holdouts, and build/dependency folders.
  const ls = spawnSync("git", ["--no-optional-locks", "-c", "core.quotePath=false", "ls-files", "--others", "--exclude-standard", "-z", "--", ...pathspecs], {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1 << 20,
  });
  if (ls.status === 0 && ls.stdout) {
    const extraParts = [];
    let budgetLeft = Math.max(0, maxBytes - Buffer.byteLength(out, "utf8"));
    for (const rawFile of ls.stdout.split("\0")) {
      if (!rawFile || budgetLeft <= 0) continue;
      const rel = rawFile.replace(/\\/g, "/");
      if (isExcludedDiffPath(rel, repoHoldoutDir)) continue;
      const full = path.resolve(cwd, rel);
      try {
        const st = fs.lstatSync(full);
        if (!st.isFile() || st.size > 1 << 20) continue;
        const rawBuf = fs.readFileSync(full);
        if (rawBuf.subarray(0, 8192).includes(0)) continue;
        const body = rawBuf.toString("utf8").split(/\r?\n/).map((line) => `+${line}`).join("\n");
        const block = `diff --git a/${rel} b/${rel}\nnew file\n--- /dev/null\n+++ b/${rel}\n${body}\n`;
        extraParts.push(block);
        budgetLeft -= Buffer.byteLength(block, "utf8");
      } catch { /* ignore unreadable */ }
    }
    if (extraParts.length) out = out ? `${out.replace(/\s*$/, "\n")}${extraParts.join("")}` : extraParts.join("");
  }

  if (!out) return "";
  return truncateUtf8Bytes(out, maxBytes);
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
    const summary = typeof structuredOutput.summary === "string" && structuredOutput.summary.trim() ? { summary: structuredOutput.summary.trim() } : {};
    if (structuredOutput.verdict === "ready" && !rawFindings.length) return { ready: true, findings: "", ...summary };
    const header = structuredOutput.summary ? `${structuredOutput.summary}\n` : "";
    return { ready: false, ...summary, findings: `${header}${items.join("\n")}`.trim() || "Reviewer reported not_ready" };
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

const buildReviewerPrompt = ({ slice, baseCommit, contextMap = "", embeddedDiff = "", proof = "" }) => {
  const parts = [
    `Review finished Slice ${slice.id} (${slice.goal}) independently against ${baseCommit || "HEAD~1"} using bieber-forge:reviewer 5-dimension criteria (goal, safety, architecture, ui, proof).`,
    "Do not modify any files.",
    'Return JSON matching the required schema with verdict "ready" or "not_ready", a short summary, and blockingFindings (use null for file when a finding is not file-specific).',
  ];
  if (proof) parts.push(`## Already run by the loop on this exact working tree\n\n${proof}\n\nDo not report these as missing proof, and you do not have to run them again. Judge the code, the tests and the acceptance checks.`);
  if (contextMap) parts.push(`## Codebase Blast-Radius Map\n\n${contextMap}`);
  if (embeddedDiff) parts.push(`## Git Diff (${baseCommit || "HEAD~1"}..working-tree)\n\n\`\`\`diff\n${embeddedDiff}\n\`\`\``);
  return parts.join("\n\n");
};

/** Claude Code CLI RunnerAdapter (supports --json-schema for structured reviews). */
export function createClaudeAdapter({ model = "sonnet", reviewerModel = "opus", permissionMode = "acceptEdits", pluginDir = PLUGIN_ROOT, timeoutMs = 1800000 } = {}) {
  const invoke = async (cwd, prompt, targetModel, maxUsd, modeFlag, jsonSchema = null, signal = null, allowedTools = []) => {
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
    // A headless session cannot ask. Without these it cannot run the check or read the plugin's own reference files.
    const plugin = pluginDir.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, drive) => drive.toLowerCase()).replace(/^\/+/, "");
    args.push("--allowedTools", ...allowedTools, `Read(//${plugin}/**)`);
    const r = await spawnBinAsync(resolved, args, {
      cwd, input: prompt, timeout: timeoutMs, maxBuffer: 1 << 27, env, signal,
    });
    if (r.aborted) return { runtime: "claude", model: targetModel, usd: 0, seconds: (Date.now() - started) / 1000, text: "", structuredOutput: null, error: "aborted", aborted: true };
    return { runtime: "claude", model: targetModel, ...parseClaudeResult(r, (Date.now() - started) / 1000) };
  };

  return {
    name: "claude",
    runSlice: ({ dir, prompt, maxUsd, model: overrideModel, signal, allowedTools }) => invoke(dir, prompt, overrideModel || model, maxUsd, permissionMode, null, signal, allowedTools),
    runReviewer: async ({ dir, slice, baseCommit, maxUsd, model: overrideModel, contextMap, proof, signal }) => {
      const targetModel = overrideModel || reviewerModel;
      const res = await invoke(dir, buildReviewerPrompt({ slice, baseCommit, contextMap, proof }), targetModel, maxUsd, "plan", REVIEW_SCHEMA, signal);
      if (res.aborted) return { runtime: "claude", model: targetModel, ready: false, findings: "aborted", usd: 0, seconds: res.seconds, error: "aborted", aborted: true };
      if (res.error) return { runtime: "claude", model: targetModel, ready: false, findings: res.error, usd: res.usd, seconds: res.seconds, ...(res.tokens ? { tokens: res.tokens } : {}), ...(res.timedOut ? { timedOut: true } : {}), error: res.error };
      const verdict = parseReviewVerdict(res.structuredOutput, res.text);
      return { runtime: "claude", model: targetModel, ...verdict, usd: res.usd, seconds: res.seconds, ...(res.tokens ? { tokens: res.tokens } : {}), error: null };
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
      if (r.aborted) return { runtime: "codex", model: targetModel || null, usd: 0, seconds: (Date.now() - started) / 1000, text: "", error: "aborted", aborted: true };
      const lastMsg = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf8") : "";
      return { runtime: "codex", model: targetModel || null, ...parseCodexJsonl(r.stdout, lastMsg, r, (Date.now() - started) / 1000) };
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* best-effort */ }
    }
  };

  return {
    name: "codex",
    runSlice: ({ dir, prompt, model: overrideModel, signal }) => invoke(dir, prompt, overrideModel ?? model, sandbox, null, signal),
    runReviewer: async ({ dir, slice, baseCommit, model: overrideModel, contextMap, proof, signal }) => {
      const targetModel = overrideModel ?? reviewerModel ?? model;
      const res = await invoke(dir, buildReviewerPrompt({ slice, baseCommit, contextMap, proof }), targetModel, "read-only", REVIEW_SCHEMA, signal);
      if (res.aborted) return { runtime: "codex", model: targetModel || null, ready: false, findings: "aborted", usd: 0, seconds: res.seconds, error: "aborted", aborted: true };
      if (res.error) return { runtime: "codex", model: targetModel || null, ready: false, findings: res.error, usd: res.usd, seconds: res.seconds, tokens: res.tokens, ...(res.timedOut ? { timedOut: true } : {}), error: res.error };
      const cleanText = stripJsonFence(res.text);
      const structured = parseTrailingJson(cleanText);
      const verdict = parseReviewVerdict(structured, cleanText);
      return { runtime: "codex", model: targetModel || null, ...verdict, usd: res.usd, seconds: res.seconds, tokens: res.tokens, error: null };
    },
  };
}

/** Google Gemini CLI RunnerAdapter (`gemini -p "" --output-format json --approval-mode ...`). */
export function createGeminiAdapter({ model = null, reviewerModel = null, approvalMode = "yolo", reviewerApprovalMode = "plan", timeoutMs = 1800000 } = {}) {
  const invoke = async (cwd, prompt, targetModel, modeFlag, signal = null) => {
    const started = Date.now();
    const resolved = resolveBin("GEMINI_BIN", "gemini");
    const args = ["-p", "", "--output-format", "json", "--approval-mode", modeFlag];
    if (targetModel) args.push("-m", targetModel);
    const r = await spawnBinAsync(resolved, args, {
      cwd,
      input: prompt,
      timeout: timeoutMs,
      maxBuffer: 1 << 27,
      signal,
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    });
    if (r.aborted) return { runtime: "gemini", model: targetModel || null, usd: 0, seconds: (Date.now() - started) / 1000, text: "", error: "aborted", aborted: true };
    return { runtime: "gemini", model: targetModel || null, ...parseGeminiJson(r.stdout, r, (Date.now() - started) / 1000) };
  };

  return {
    name: "gemini",
    runSlice: ({ dir, prompt, model: overrideModel, signal }) => invoke(dir, prompt, overrideModel ?? model, approvalMode, signal),
    runReviewer: async ({ dir, slice, baseCommit, model: overrideModel, contextMap, proof, signal }) => {
      const targetModel = overrideModel ?? reviewerModel ?? model;
      const embeddedDiff = boundedGitDiff(dir, baseCommit);
      const res = await invoke(dir, buildReviewerPrompt({ slice, baseCommit, contextMap, embeddedDiff, proof }), targetModel, reviewerApprovalMode, signal);
      if (res.aborted) return { runtime: "gemini", model: targetModel || null, ready: false, findings: "aborted", usd: 0, seconds: res.seconds, error: "aborted", aborted: true };
      if (res.error) return { runtime: "gemini", model: targetModel || null, ready: false, findings: res.error, usd: res.usd, seconds: res.seconds, tokens: res.tokens, ...(res.timedOut ? { timedOut: true } : {}), error: res.error };
      const cleanText = stripJsonFence(res.text);
      const structured = parseTrailingJson(cleanText);
      const verdict = parseReviewVerdict(structured, cleanText);
      return { runtime: "gemini", model: targetModel || null, ...verdict, usd: res.usd, seconds: res.seconds, tokens: res.tokens, error: null };
    },
  };
}

/** Wraps primary + ordered fallback adapter chain (plus cross-model reviewer) with automatic quota failover and cross-runtime model stripping. */
export function createFailoverAdapter({ primary, fallback = null, fallbacks = null, reviewerPrimary = null, reviewerFallback = undefined, reviewerFallbacks = undefined }) {
  const dedupe = (list) => {
    const seen = new Set();
    const out = [];
    for (const a of list) {
      if (!a || seen.has(a)) continue;
      seen.add(a);
      out.push(a);
    }
    return out;
  };
  const sliceFallbacks = Array.isArray(fallbacks) ? fallbacks.filter(Boolean) : (fallback ? [fallback] : []);
  const sliceChain = dedupe([primary, ...sliceFallbacks]);

  const revPrimary = reviewerPrimary || primary;
  const sameAsPrimary = revPrimary === primary || (Boolean(revPrimary?.name) && revPrimary.name === primary?.name);
  let revFallbackList;
  if (Array.isArray(reviewerFallbacks)) revFallbackList = reviewerFallbacks.filter(Boolean);
  else if (reviewerFallback !== undefined) revFallbackList = reviewerFallback ? [reviewerFallback] : [];
  else if (sliceFallbacks.length) revFallbackList = sameAsPrimary ? sliceFallbacks : [primary, ...sliceFallbacks];
  else revFallbackList = [];
  const revChain = dedupe([revPrimary, ...revFallbackList]);

  const runChain = async (chain, method, ctx) => {
    const firstAdapter = chain[0];
    const firstName = firstAdapter?.name || "primary";
    let totalUsd = 0;
    let totalSeconds = 0;
    const totalTokens = { input: 0, cachedInput: 0, output: 0 };
    let hasTokens = false;
    let anyTimedOut = false;
    const attempted = [];
    let primaryError = null;

    for (let i = 0; i < chain.length; i++) {
      const adapter = chain[i];
      const runtimeName = adapter.name || `runtime-${i}`;
      // Strip primary-runtime model override when crossing into a different runtime adapter.
      const callCtx = i > 0 && adapter.name !== firstAdapter.name && ctx && "model" in ctx
        ? { ...ctx, model: undefined }
        : ctx;
      const res = await adapter[method](callCtx);
      const effectiveRuntime = res?.runtime || runtimeName;
      attempted.push(effectiveRuntime);
      totalUsd += res?.usd ?? 0;
      totalSeconds += res?.seconds ?? 0;
      if (res?.tokens && typeof res.tokens === "object") {
        hasTokens = true;
        totalTokens.input += Number(res.tokens.input) || 0;
        totalTokens.cachedInput += Number(res.tokens.cachedInput) || 0;
        totalTokens.output += Number(res.tokens.output) || 0;
      }
      if (res?.timedOut) anyTimedOut = true;

      const stop = i === chain.length - 1 || res?.aborted || ctx?.signal?.aborted || !res?.error || !isQuotaError(res.error);
      if (stop) {
        if (i === 0) return { runtime: effectiveRuntime, ...res };
        return {
          ...res,
          usd: totalUsd,
          seconds: totalSeconds,
          ...(hasTokens ? { tokens: totalTokens } : {}),
          ...(anyTimedOut ? { timedOut: true } : {}),
          runtime: effectiveRuntime,
          failoverFrom: firstName,
          failoverTo: effectiveRuntime,
          failoverChain: attempted,
          primaryError,
        };
      }
      if (i === 0) primaryError = res.error;
    }
    return { runtime: firstName, error: "no adapter available", usd: 0, seconds: 0 };
  };

  return {
    name: primary.name || "primary",
    runSlice: (ctx) => runChain(sliceChain, "runSlice", ctx),
    runReviewer: (ctx) => runChain(revChain, "runReviewer", ctx),
  };
}
