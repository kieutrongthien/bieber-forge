// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Zero-dependency UI craft gate: enforces design-system token compliance, anti-AI-slop rules,
// static semantic a11y checks, prefers-reduced-motion coverage, the real pages in a browser (ui.pages, see
// forge-pages.mjs), and optional project ui.command.
//
//   node forge-ui.mjs [--dir <project>] [--static-only] [--skip-command] [--json]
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
const LINE_COMMENT_EXT_RE = /\.(?:tsx|jsx|ts|js|scss|sass|less)$/i;

const CSS_PROP_COLOR_RE = /(?:^|[{;\s])(?!content\s*:)([a-z-]+)\s*:\s*[^;{}\n]*(?<!url\()(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\s*\()/i;
const RAW_COLOR_VAL_RE = /(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\s*\()/i;
const MARKUP_COLOR_ATTR_RE = /\b(?:style|color|background|backgroundColor|border(?:Top|Right|Bottom|Left|Color)?|fill|stroke)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\{([^}]*)\}\}|\{([^}]*)\})|\b(?:color|background|backgroundColor|border(?:Top|Right|Bottom|Left|Color)?|fill|stroke)\s*:\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/gi;
const LOREM_RE = /\b(?:lorem\s+ipsum|dolor\s+sit\s+amet|consectetur\s+adipiscing)\b/i;
const TW_SLOP_GRADIENT_RE = /\bfrom-(?:purple|violet|indigo)-\d{2,3}\b[^\n"']*\bto-(?:indigo|purple|violet|fuchsia|pink)-\d{2,3}\b|\bto-(?:indigo|purple|violet|fuchsia|pink)-\d{2,3}\b[^\n"']*\bfrom-(?:purple|violet|indigo)-\d{2,3}\b/i;
const CSS_SLOP_GRADIENT_RE = /linear-gradient\([^)]*(?:#6366f1|#7c3aed|#8b5cf6|#a855f7|#4f46e5|#9333ea)[^)]*\)/gi;

function listFiles(root) {
  const out = git(root, ["-c", "core.quotePath=false", "ls-files", "-co", "--exclude-standard", "-z"]);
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

/**
 * Single-pass string- and markup-aware comment stripper preserving newlines.
 * In HTML/Vue/Svelte text nodes, apostrophes (`User's`, `Don't`) never trigger JS string mode;
 * inside tags, `{...}` expressions, JS/TSX code, or `<script>`/`<style>` blocks, quotes protect URLs (`//cdn...`) and globs (`src/**\/*.tsx`).
 */
function stripCommentsPreserveLines(text, { allowHtml, allowLine, pureHtml }) {
  let out = "";
  let i = 0;
  const n = text.length;
  let quote = null;
  let inTag = false;
  let braceDepth = 0;
  let rawBlockEnd = null; // "</script" or "</style"

  const quotesActive = () => !pureHtml || inTag || braceDepth > 0 || rawBlockEnd !== null;

  while (i < n) {
    const ch = text[i];
    const next = text[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < n) { out += text[i + 1]; i += 2; continue; }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (allowHtml && !inTag && rawBlockEnd === null && text.startsWith("<!--", i)) {
      out += "    ";
      i += 4;
      while (i < n && !text.startsWith("-->", i)) {
        out += text[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (text.startsWith("-->", i)) { out += "   "; i += 3; }
      continue;
    }
    if (ch === "/" && next === "*" && (!pureHtml || rawBlockEnd !== null || braceDepth > 0)) {
      out += "  ";
      i += 2;
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) {
        out += text[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i + 1 < n) { out += "  "; i += 2; }
      continue;
    }
    if ((allowLine || rawBlockEnd === "</script") && ch === "/" && next === "/") {
      while (i < n && text[i] !== "\n") { out += " "; i++; }
      continue;
    }
    if (pureHtml && rawBlockEnd !== null && text.slice(i, i + rawBlockEnd.length).toLowerCase() === rawBlockEnd) {
      rawBlockEnd = null;
      inTag = true;
      out += ch;
      i++;
      continue;
    }
    if (pureHtml && rawBlockEnd === null && !inTag && ch === "<" && /[a-zA-Z!/]/.test(next || "")) {
      const m = text.slice(i, i + 12).match(/^<(script|style)(?=[\s>])/i);
      if (m) rawBlockEnd = `</${m[1].toLowerCase()}`;
      inTag = true;
      out += ch;
      i++;
      continue;
    }
    if (pureHtml && inTag && ch === ">" && braceDepth === 0) {
      inTag = false;
      out += ch;
      i++;
      continue;
    }
    if (ch === "{" && (!pureHtml || inTag || rawBlockEnd !== null)) {
      braceDepth++;
      out += ch;
      i++;
      continue;
    }
    if (ch === "}" && braceDepth > 0) {
      braceDepth--;
      out += ch;
      i++;
      continue;
    }
    // For TSX/JSX, only enter string quotes inside code/attributes/expressions (not apostrophes inside JSX text between `>` and `<`).
    const isJsxTextQuote = !pureHtml && allowHtml && ch === "'" && !inTag && braceDepth === 0 && /[a-zA-Z]/.test(text[i - 1] || "") && /[a-zA-Z]/.test(next || "");
    if ((ch === '"' || ch === "'" || ch === "`") && quotesActive() && !isJsxTextQuote) {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

const OPEN_TAG_STICKY_RE = /<([a-zA-Z][a-zA-Z0-9_-]*)(?=[\s/>])/y;

/**
 * O(N) quote- and `{...}`-balanced opening tag scanner for HTML/JSX/Vue/Svelte so JSX arrow
 * functions (`onClick={() => open()}`) never prematurely terminate an opening tag.
 */
function scanOpenTags(text) {
  const tags = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    if (text[i] !== "<") { i++; continue; }
    const start = i;
    OPEN_TAG_STICKY_RE.lastIndex = i;
    const m = OPEN_TAG_STICKY_RE.exec(text);
    if (!m) { i++; continue; }
    const name = m[1];
    let j = i + m[0].length;
    let quote = null;
    let braceDepth = 0;
    while (j < n) {
      const ch = text[j];
      if (quote) {
        if (ch === "\\" && j + 1 < n) { j += 2; continue; }
        if (ch === quote) quote = null;
        j++;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") { quote = ch; j++; continue; }
      if (ch === "{") { braceDepth++; j++; continue; }
      if (ch === "}" && braceDepth > 0) { braceDepth--; j++; continue; }
      if (ch === ">" && braceDepth === 0) break;
      j++;
    }
    if (j >= n) break;
    const rawAttrs = text.slice(i + m[0].length, j);
    const selfClosing = /\/\s*$/.test(rawAttrs);
    const attrs = selfClosing ? rawAttrs.replace(/\/\s*$/, "") : rawAttrs;
    tags.push({ name: name.toLowerCase(), attrs, start, end: j + 1, selfClosing });
    i = j + 1;
  }
  return tags;
}

function hasMarkupRawColor(line) {
  MARKUP_COLOR_ATTR_RE.lastIndex = 0;
  for (const m of line.matchAll(MARKUP_COLOR_ATTR_RE)) {
    const val = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6] ?? m[7] ?? "").replace(/url\([^)]*\)/gi, " ");
    if (RAW_COLOR_VAL_RE.test(val)) return true;
  }
  return false;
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
  for (const key of ["pages", "command"]) if (ui[key] !== undefined && (typeof ui[key] !== "string" || !ui[key].trim())) return `ui.${key} must be a non-empty string`;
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
  const onSig = () => { kill("SIGKILL"); process.exit(1); };
  process.on("SIGINT", onSig);
  process.on("SIGTERM", onSig);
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
    process.off("SIGINT", onSig);
    process.off("SIGTERM", onSig);
    for (const h of handles) { try { fs.closeSync(h); } catch { /* closed */ } }
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* best-effort */ }
  }
}

function inferRoot() {
  const here = path.dirname(real(fileURLToPath(import.meta.url)));
  if (path.basename(here) === "hooks" && path.basename(path.dirname(here)) === ".claude") {
    return path.dirname(path.dirname(here));
  }
  return projectRoot(process.cwd());
}

/** Runs static UI craft checks, opens ui.pages, and runs ui.command. `staticOnly` skips the last two, `skipCommand` the last one. */
export async function runUiGate(dir, { staticOnly = false, skipCommand = false, env = {} } = {}) {
  const root = dir ? real(path.resolve(dir)) : inferRoot();
  const config = readConfig(root);
  if (config.error) return { status: "error", error: config.error, filesChecked: 0, violations: [] };
  if (config.ui === undefined || config.ui === false) return { status: "empty", filesChecked: 0, violations: [] };

  const cfgErr = validateUiConfig(config.ui);
  if (cfgErr) return { status: "error", error: cfgErr, filesChecked: 0, violations: [] };

  const ui = config.ui;
  const isIncluded = matcher(ui.include?.length ? ui.include : DEFAULT_INCLUDE);
  const isIgnored = matcher([...DEFAULT_IGNORE, ...(ui.ignore ?? [])]);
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

    const isStyle = STYLE_EXT_RE.test(rel);
    const isMarkup = MARKUP_EXT_RE.test(rel);
    const pureHtml = /\.(?:html|htm|vue|svelte)$/i.test(rel);
    const tokenFile = isTokenFile(rel);
    const clean = stripCommentsPreserveLines(raw, {
      allowHtml: isMarkup,
      allowLine: LINE_COMMENT_EXT_RE.test(rel),
      pureHtml,
    });
    const cleanLines = clean.split(/\r?\n/);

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
        // For CSS lines, strip selector prefixes before `{`, quoted strings (`content: "Order #1234"`), and `url(#...)` references before checking colors.
        const cssChecked = isStyle
          ? line.replace(/[^{};]*\{/g, "{").replace(/"[^"]*"|'[^']*'|url\([^)]*\)/g, " ")
          : line;
        if ((isStyle && CSS_PROP_COLOR_RE.test(cssChecked)) || (isMarkup && hasMarkupRawColor(line))) {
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
        if (TW_SLOP_GRADIENT_RE.test(line)) {
          violations.push({ rule: "ui-ai-slop", file: rel, line: lineNo, message: `${rel}:${lineNo} uses default purple/indigo AI-slop gradient` });
        }
      }
    }

    if (forbidAiSlop) {
      for (const m of clean.matchAll(CSS_SLOP_GRADIENT_RE)) {
        const ln = lineNumberAt(clean, m.index);
        if (ignoredLines.has(ln)) continue;
        violations.push({ rule: "ui-ai-slop", file: rel, line: ln, message: `${rel}:${ln} uses default purple/indigo AI-slop gradient` });
      }
    }

    if (requireA11y && isMarkup) {
      const tags = scanOpenTags(clean);
      for (const tag of tags) {
        const ln = lineNumberAt(clean, tag.start);
        if (ignoredLines.has(ln)) continue;
        if (tag.name === "img") {
          if (!/\b(?:alt|:alt|v-bind:alt)\s*=/i.test(tag.attrs)) {
            violations.push({ rule: "ui-a11y", file: rel, line: ln, message: `${rel}:${ln} <img> is missing an alt attribute` });
          }
        }
        if ((tag.name === "div" || tag.name === "span") && /\b(?:onClick|@click|v-on:click)\s*=/i.test(tag.attrs)) {
          if (!/\brole\s*=/i.test(tag.attrs) || !/\btabindex\s*=/i.test(tag.attrs)) {
            violations.push({ rule: "ui-a11y", file: rel, line: ln, message: `${rel}:${ln} clickable <${tag.name}> must declare role and tabIndex (or use <button>)` });
          }
        }
        if (/\brole\s*=\s*["']dialog["']/i.test(tag.attrs)) {
          if (!/\b(?:aria-label|aria-labelledby)\s*=/i.test(tag.attrs)) {
            violations.push({ rule: "ui-a11y", file: rel, line: ln, message: `${rel}:${ln} dialog is missing aria-label or aria-labelledby` });
          }
        }
        if (tag.name === "button" && !tag.selfClosing) {
          const rest = clean.slice(tag.end);
          const closeMatch = rest.match(/<\/button\s*>/i);
          if (closeMatch) {
            const inner = rest.slice(0, closeMatch.index);
            const strippedTags = inner.replace(/<[^>]+>/g, "").trim();
            const hasIcon = /<(?:svg|icon|i)\b/i.test(inner);
            if (!strippedTags && hasIcon && !/\b(?:aria-label|aria-labelledby|title)\s*=/i.test(tag.attrs)) {
              violations.push({ rule: "ui-a11y", file: rel, line: ln, message: `${rel}:${ln} icon-only <button> is missing aria-label, aria-labelledby, or title` });
            }
          }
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

  const uiCmd = (windows && ui.windows) || ui.command;
  let pages = null;
  if (!staticOnly && ui.pages) {
    // Loaded only here: a project may still have an older copy of the hooks.
    const { openPages } = await import("./forge-pages.mjs");
    pages = await openPages(root, { command: ui.pages, env });
    for (const message of pages.problems) violations.push({ rule: "ui-page", file: null, line: null, message });
  }
  if (!staticOnly && !skipCommand && uiCmd) {
    const cmdRes = await runUiCommand(root, ui, env);
    if (!cmdRes.ok) {
      violations.push({ rule: "ui-command-failed", file: null, line: null, message: cmdRes.message });
    }
  }

  return {
    status: violations.length ? "fail" : "pass",
    filesChecked: files.length,
    violations,
    ...(pages ? { pages: { opened: pages.opened, shots: pages.shots } } : {}),
    ...(pages?.warning ? { warnings: [pages.warning] } : {}),
  };
}

async function runCli() {
  const { values: v } = parseArgs({
    options: {
      dir: { type: "string" },
      "static-only": { type: "boolean" },
      "skip-command": { type: "boolean" },
      json: { type: "boolean" },
    },
  });
  const res = await runUiGate(v.dir ? path.resolve(v.dir) : undefined, { staticOnly: Boolean(v["static-only"]), skipCommand: Boolean(v["skip-command"]) });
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
  if (!v.json) {
    for (const w of res.warnings ?? []) process.stdout.write(`Warning: ${w}\n`);
    if (res.pages?.shots.length) process.stdout.write(`Opened ${res.pages.opened} page(s). Look at the screenshots, the gate cannot judge them:\n${res.pages.shots.map((s) => `- ${s}\n`).join("")}`);
  }
  if (res.status === "error") process.exit(1);
  if (res.status === "fail") process.exit(2);
  process.exit(0);
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  runCli().catch((e) => { process.stderr.write(`bieber-forge ui error: ${e.message}\n`); process.exit(1); });
}
