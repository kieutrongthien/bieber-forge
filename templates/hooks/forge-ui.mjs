// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Zero-dependency UI craft gate: enforces design-system token compliance, anti-AI-slop rules,
// static semantic a11y checks, prefers-reduced-motion coverage, and optional project ui.command.
//
//   node forge-ui.mjs [--dir <project>] [--static-only] [--json]
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import * as common from "./forge-common.mjs";

const { git, matcher, projectRoot, readConfig, windows } = common;
const real = common.real ?? ((p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } });

const IGNORE_MARKER = "forge-ui-ignore";
const DEFAULT_INCLUDE = ["**/*.css", "**/*.scss", "**/*.tsx", "**/*.jsx", "**/*.vue", "**/*.svelte", "**/*.html"];
const DEFAULT_IGNORE = ["**/node_modules/**", "**/dist/**", "**/build/**", "**/*.test.*", "**/*.spec.*", "**/prototypes/**"];
const DEFAULT_TOKENS = ["**/tokens.*", "**/theme.*", "**/variables.*"];
const SKIP_DIRS = new Set(["node_modules", "vendor", ".git", "dist", "build", "target", "out", ".next", ".nuxt", ".output", ".venv", "venv", "coverage", ".claude"]);
const STYLE_EXT_RE = /\.(?:css|scss|sass|less)$/i;
const MARKUP_EXT_RE = /\.(?:html|htm|tsx|jsx|vue|svelte)$/i;

const CSS_PROP_COLOR_RE = /[a-z-]+\s*:\s*[^;}\n]*(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\s*\()/i;
const MARKUP_INLINE_COLOR_RE = /\b(?:style|color|background|backgroundColor|borderColor|fill|stroke)\s*[:=]\s*[^\n>}]*(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\s*\()/i;
const LOREM_RE = /\b(?:lorem\s+ipsum|dolor\s+sit\s+amet|consectetur\s+adipiscing)\b/i;
const TW_SLOP_GRADIENT_RE = /\bfrom-(?:purple|violet|indigo)-\d{2,3}\b[^\n"']*\bto-(?:indigo|purple|violet|fuchsia|pink)-\d{2,3}\b|\bto-(?:indigo|purple|violet|fuchsia|pink)-\d{2,3}\b[^\n"']*\bfrom-(?:purple|violet|indigo)-\d{2,3}\b/i;
const CSS_SLOP_GRADIENT_RE = /linear-gradient\([^)]*(?:#6366f1|#7c3aed|#8b5cf6|#a855f7|#4f46e5|#9333ea)[^)]*\)/i;

function listFiles(root) {
  const out = git(root, ["ls-files", "-co", "--exclude-standard", "-z"]);
  if (out !== null) {
    return [...new Set(out.split("\0").filter(Boolean))]
      .map((f) => f.replace(/\\/g, "/"))
      .filter((f) => !f.split("/").some((s) => SKIP_DIRS.has(s)) && fs.existsSync(path.join(root, f)));
  }
  const files = [];
  const walk = (rel) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p); }
      else if (e.isFile()) files.push(p);
    }
  };
  walk("");
  return files;
}

/** Strips CSS/JS/HTML comments while keeping newlines intact so reported line numbers stay exact. */
function stripCommentsPreserveLines(text) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  return text
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/(^|[^:\\])\/\/[^\n]*/g, (m, pre) => `${pre}${" ".repeat(m.length - pre.length)}`);
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text[i] === "\n") line++;
  return line;
}

function validateUiConfig(ui) {
  if (ui === undefined || ui === null || ui === false) return null;
  if (typeof ui !== "object" || Array.isArray(ui)) return "ui must be an object or false";
  for (const key of ["include", "ignore", "tokenFiles"]) {
    if (ui[key] !== undefined && (!Array.isArray(ui[key]) || ui[key].some((p) => typeof p !== "string" || !p.trim()))) {
      return `ui.${key} must be an array of non-empty glob strings`;
    }
  }
  for (const key of ["forbidRawColors", "forbidAiSlop", "requireA11y", "requireReducedMotion"]) {
    if (ui[key] !== undefined && typeof ui[key] !== "boolean") return `ui.${key} must be a boolean`;
  }
  if (ui.command !== undefined && (typeof ui.command !== "string" || !ui.command.trim())) return "ui.command must be a non-empty string";
  if (ui.windows !== undefined && (typeof ui.windows !== "string" || !ui.windows.trim())) return "ui.windows must be a non-empty string";
  if (ui.timeoutSeconds !== undefined && (!Number.isInteger(ui.timeoutSeconds) || ui.timeoutSeconds < 5 || ui.timeoutSeconds > 3600)) {
    return "ui.timeoutSeconds must be an integer between 5 and 3600";
  }
  return null;
}

async function runUiCommand(root, uiCfg, env = {}) {
  const cmd = (windows && uiCfg.windows) || uiCfg.command;
  const limit = Math.max(5, Number(uiCfg.timeoutSeconds) || 180);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-ui-cmd-"));
  const files = ["out", "err"].map((n) => path.join(tmpDir, n));
  const handles = files.map((f) => fs.openSync(f, "w"));
  const childEnv = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CLAUDE_PROJECT_DIR: root, ...env };
  delete childEnv.NODE_TEST_CONTEXT;
  const child = spawn(cmd, {
    cwd: root,
    shell: true,
    stdio: ["ignore", ...handles],
    detached: !windows,
    windowsHide: true,
    env: childEnv,
  });
  const kill = (sig) => {
    if (!child.pid) return;
    if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    else try { process.kill(-child.pid, sig); } catch { /* gone */ }
  };
  try {
    const exit = new Promise((resolve) => { child.on("error", () => resolve(127)); child.on("exit", (c) => resolve(c ?? 1)); });
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve("late"), limit * 1000); });
    const code = await Promise.race([exit, late]);
    clearTimeout(timer);
    if (code === "late") {
      kill("SIGTERM");
      await Promise.race([exit, new Promise((r) => setTimeout(r, 1500))]);
      kill("SIGKILL");
      return { ok: false, message: `ui.command timed out after ${limit}s (${cmd})` };
    }
    if (code === 0) return { ok: true };
    const tail = files.map((f) => { try { return fs.readFileSync(f, "utf8").slice(-1500).trim(); } catch { return ""; } }).filter(Boolean).join("\n").slice(-1500);
    return { ok: false, message: `ui.command failed (${cmd}): ${tail || `exit ${code}`}` };
  } finally {
    for (const h of handles) { try { fs.closeSync(h); } catch { /* closed */ } }
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* best-effort */ }
  }
}

/** Runs static UI craft checks and optional ui.command (skipped when staticOnly is true). */
export async function runUiGate(dir, { staticOnly = false, env = {} } = {}) {
  const root = projectRoot(dir);
  const config = readConfig(root);
  if (config.error) return { status: "error", error: config.error, filesChecked: 0, violations: [] };
  if (config.ui === undefined || config.ui === false) return { status: "empty", filesChecked: 0, violations: [] };

  const cfgErr = validateUiConfig(config.ui);
  if (cfgErr) return { status: "error", error: cfgErr, filesChecked: 0, violations: [] };

  const ui = config.ui;
  const isIncluded = matcher(ui.include?.length ? ui.include : DEFAULT_INCLUDE);
  const isIgnored = matcher(ui.ignore ?? DEFAULT_IGNORE);
  const isTokenFile = matcher(ui.tokenFiles?.length ? ui.tokenFiles : DEFAULT_TOKENS);
  const forbidRawColors = ui.forbidRawColors !== false;
  const forbidAiSlop = ui.forbidAiSlop !== false;
  const requireA11y = ui.requireA11y !== false;
  const requireReducedMotion = ui.requireReducedMotion !== false;

  const files = listFiles(root).filter((f) => isIncluded(f) && !isIgnored(f));
  const violations = [];
  let firstKeyframeFile = null;
  let hasReducedMotion = false;

  for (const rel of files) {
    let raw;
    try { raw = fs.readFileSync(path.join(root, rel), "utf8"); } catch { continue; }
    const rawLines = raw.split(/\r?\n/);
    const ignoredLines = new Set();
    rawLines.forEach((l, i) => { if (l.includes(IGNORE_MARKER)) ignoredLines.add(i + 1); });

    const clean = stripCommentsPreserveLines(raw);
    const cleanLines = clean.split(/\r?\n/);
    const isStyle = STYLE_EXT_RE.test(rel);
    const isMarkup = MARKUP_EXT_RE.test(rel);
    const tokenFile = isTokenFile(rel);

    if (isStyle) {
      if (/@keyframes\b/i.test(clean) && !firstKeyframeFile) firstKeyframeFile = rel;
      if (/prefers-reduced-motion/i.test(clean)) hasReducedMotion = true;
    }

    for (let i = 0; i < cleanLines.length; i++) {
      const lineNo = i + 1;
      if (ignoredLines.has(lineNo)) continue;
      const line = cleanLines[i];
      if (!line.trim()) continue;

      if (forbidRawColors && !tokenFile) {
        if ((isStyle && CSS_PROP_COLOR_RE.test(line)) || (isMarkup && MARKUP_INLINE_COLOR_RE.test(line))) {
          violations.push({
            rule: "ui-raw-color",
            file: rel,
            line: lineNo,
            message: `${rel}:${lineNo} uses raw hex/rgb/hsl color outside tokenFiles; use design tokens instead`,
          });
        }
      }

      if (forbidAiSlop) {
        if (LOREM_RE.test(line)) {
          violations.push({ rule: "ui-ai-slop", file: rel, line: lineNo, message: `${rel}:${lineNo} contains placeholder Lorem Ipsum copy` });
        }
        if (TW_SLOP_GRADIENT_RE.test(line) || CSS_SLOP_GRADIENT_RE.test(line)) {
          violations.push({ rule: "ui-ai-slop", file: rel, line: lineNo, message: `${rel}:${lineNo} uses default purple/indigo AI-slop gradient` });
        }
      }
    }

    if (requireA11y && isMarkup) {
      for (const m of clean.matchAll(/<img\b([^>]*)>/gi)) {
        const ln = lineNumberAt(clean, m.index);
        if (ignoredLines.has(ln)) continue;
        if (!/\b(?:alt|:alt|v-bind:alt)\s*=/i.test(m[1])) {
          violations.push({ rule: "ui-a11y", file: rel, line: ln, message: `${rel}:${ln} <img> is missing an alt attribute` });
        }
      }
      for (const m of clean.matchAll(/<(div|span)\b([^>]*\b(?:onClick|@click|v-on:click)\s*=[^>]*)>/gi)) {
        const ln = lineNumberAt(clean, m.index);
        if (ignoredLines.has(ln)) continue;
        const attrs = m[2];
        if (!/\brole\s*=/i.test(attrs) || !/\btabindex\s*=/i.test(attrs)) {
          violations.push({ rule: "ui-a11y", file: rel, line: ln, message: `${rel}:${ln} clickable <${m[1]}> must declare role and tabIndex (or use <button>)` });
        }
      }
      for (const m of clean.matchAll(/<[a-zA-Z0-9_-]+\b([^>]*\brole\s*=\s*["']dialog["'][^>]*)>/gi)) {
        const ln = lineNumberAt(clean, m.index);
        if (ignoredLines.has(ln)) continue;
        if (!/\b(?:aria-label|aria-labelledby)\s*=/i.test(m[1])) {
          violations.push({ rule: "ui-a11y", file: rel, line: ln, message: `${rel}:${ln} dialog is missing aria-label or aria-labelledby` });
        }
      }
      for (const m of clean.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
        const ln = lineNumberAt(clean, m.index);
        if (ignoredLines.has(ln)) continue;
        const attrs = m[1];
        const inner = m[2];
        const strippedTags = inner.replace(/<[^>]+>/g, "").trim();
        const hasIcon = /<(?:svg|icon|i)\b/i.test(inner);
        if (!strippedTags && hasIcon && !/\b(?:aria-label|aria-labelledby|title)\s*=/i.test(attrs)) {
          violations.push({ rule: "ui-a11y", file: rel, line: ln, message: `${rel}:${ln} icon-only <button> is missing aria-label, aria-labelledby, or title` });
        }
      }
    }
  }

  if (requireReducedMotion && firstKeyframeFile && !hasReducedMotion) {
    violations.push({
      rule: "ui-reduced-motion",
      file: firstKeyframeFile,
      line: 1,
      message: `${firstKeyframeFile} defines @keyframes animations, but no scanned stylesheet handles prefers-reduced-motion`,
    });
  }

  if (!staticOnly && ui.command) {
    const cmdRes = await runUiCommand(root, ui, env);
    if (!cmdRes.ok) {
      violations.push({ rule: "ui-command-failed", file: null, line: null, message: cmdRes.message });
    }
  }

  return {
    status: violations.length ? "fail" : "pass",
    filesChecked: files.length,
    violations,
  };
}

async function runCli() {
  const { values: v } = parseArgs({
    options: {
      dir: { type: "string" },
      "static-only": { type: "boolean" },
      json: { type: "boolean" },
    },
  });
  const res = await runUiGate(v.dir ? path.resolve(v.dir) : undefined, { staticOnly: Boolean(v["static-only"]) });
  if (v.json) {
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  } else if (res.status === "error") {
    process.stderr.write(`bieber-forge ui error: ${res.error}\n`);
  } else if (res.status === "fail") {
    process.stderr.write(`bieber-forge ui failed (${res.violations.length} violation${res.violations.length === 1 ? "" : "s"}):\n`);
    for (const x of res.violations) process.stderr.write(`- [${x.rule}] ${x.message}\n`);
  } else if (res.status === "pass") {
    process.stdout.write(`bieber-forge ui: pass (${res.filesChecked} file${res.filesChecked === 1 ? "" : "s"} checked)\n`);
  }
  if (res.status === "error") process.exit(1);
  if (res.status === "fail") process.exit(2);
  process.exit(0);
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  runCli().catch((e) => { process.stderr.write(`bieber-forge ui error: ${e.message}\n`); process.exit(1); });
}
