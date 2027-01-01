// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Anti-reward-hacking test integrity & diff-scoped mutation gate. Zero dependencies.
//
//   node forge-test-integrity.mjs [--dir <project>] [--base <git-ref>] [--mutate] [--max-mutants <N>] [--json]
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import * as common from "./forge-common.mjs";

const { git, matcher, projectRoot, readConfig, windows } = common;
const real = common.real ?? ((p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } });

const IGNORE_MARKER = "forge-test-integrity-ignore";
const TEST_FILE_RE = /(?:^|\/)(?:__tests__|tests?|spec)\/|(?:\.(?:test|spec)\.[a-z0-9]+|_test\.go|Test\.(?:java|kt)|test_[^/]+\.py)$/i;
const MUTABLE_SOURCE_RE = /\.(?:js|mjs|cjs|ts|tsx|jsx|py|go)$/i;
const HASH_COMMENT_EXT_RE = /\.(?:py|rb|sh|bash|zsh|yml|yaml|toml)$/i;
const PY_EXT_RE = /\.py$/i;
const SKIP_DIRS = new Set(["node_modules", "vendor", ".git", "dist", "build", "target", "out", ".next", ".venv", "venv", "__pycache__", "coverage", ".claude"]);

const SKIP_CALL_RE = /(?:\.(?:skip|only)\s*\(|\b(?:xit|xtest|xdescribe)\s*\(|@pytest\.mark\.(?:skip|xfail)\b|@(?:Disabled|Ignore)\b|\bt\.(?:Skip|SkipNow)\s*\(|\btest\.todo\s*\(|\bskip\s*:\s*true\b)/;
const ASSERTION_CALL_RE = /\b(?:assert(?:\.\w+)?\s*\(|expect\s*\(|assertEquals\s*\(|assertTrue\s*\(|assertFalse\s*\(|assertThat\s*\(|t\.(?:Error|Errorf|Fatal|Fatalf)\s*\(|pytest\.raises\s*\()/g;
const PY_ASSERT_STMT_RE = /\bassert\s+\S/g;
const COMMENTED_ASSERT_CALL_RE = /^\s*(?:\/\/|#|\/\*)\s*.*\b(?:assert(?:\.\w+)?\s*\(|expect\s*\(|assertEquals\s*\(|assertTrue\s*\(|assertFalse\s*\(|t\.(?:Error|Errorf|Fatal|Fatalf)\s*\(|pytest\.raises\s*\()/;
const COMMENTED_PY_ASSERT_RE = /^\s*#\s*assert\s+\S/;

const BLANKET_SUPPRESSION_RES = [
  { name: "@ts-nocheck", re: /(?:^|[^:])(?:\/\/|\/\*)\s*@ts-nocheck\b/ },
  { name: "@ts-ignore", re: /(?:^|[^:])(?:\/\/|\/\*)\s*@ts-ignore\b/ },
  { name: "blanket eslint-disable", re: /\/\*\s*eslint-disable(?:-next-line|-line)?(?:\s+--[\s\S]*)?\s*\*\/|\/\/\s*eslint-disable(?:-next-line|-line)?(?:\s+--.*)?\s*$/ },
  { name: "blanket type: ignore", re: /#\s*type:\s*ignore\s*(?:#.*)?$/ },
  { name: "blanket noqa", re: /#\s*noqa\s*(?:#.*)?$/ },
  { name: "blanket nolint", re: /\/\/\s*nolint\s*$/ },
];

/** Comment-aware string masker: skips masking inside `/* ... *\/` and stops at line comments so apostrophes in comments never hide code. */
function maskStrings(line, file = "") {
  const hashComment = HASH_COMMENT_EXT_RE.test(file);
  let out = "";
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];
    if (quote) {
      if (ch === "\\" && i + 1 < line.length) { out += "  "; i++; continue; }
      if (ch === quote) { quote = null; out += ch; continue; }
      out += " ";
      continue;
    }
    if (ch === "/" && next === "/") {
      out += line.slice(i);
      break;
    }
    if (hashComment && ch === "#") {
      out += line.slice(i);
      break;
    }
    if (ch === "/" && next === "*") {
      const end = line.indexOf("*/", i + 2);
      if (end === -1) { out += line.slice(i); break; }
      out += line.slice(i, end + 2);
      i = end + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      out += ch;
      continue;
    }
    out += ch;
  }
  return out;
}

function stripInlineComment(maskedLine, file) {
  const noBlock = maskedLine.replace(/\/\*[\s\S]*?\*\//g, " ");
  let cut = noBlock.length;
  const idxJs = noBlock.indexOf("//");
  if (idxJs !== -1 && idxJs < cut) cut = idxJs;
  if (HASH_COMMENT_EXT_RE.test(file)) {
    const idxPy = noBlock.indexOf("#");
    if (idxPy !== -1 && idxPy < cut) cut = idxPy;
  }
  return noBlock.slice(0, cut);
}

function isCommentOnly(line, file) {
  if (HASH_COMMENT_EXT_RE.test(file)) return /^\s*#/.test(line);
  return /^\s*(?:\/\/|\/\*|\*)/.test(line);
}

function unquoteGitPath(raw) {
  const s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1).replace(/\\(["\\])/g, "$1");
  }
  return s;
}

/** Parses `git diff --no-prefix --unified=0` using exact hunk line counts so `+++`/`---` inside hunk bodies can never spoof headers or shift line numbers. */
export function parseUnifiedDiff(diffText) {
  const files = new Map();
  let cur = null;
  let pendingNew = false;
  let pendingSrc = null;
  let newLine = 0;
  let oldLine = 0;
  let oldLeft = 0;
  let newLeft = 0;

  for (const line of String(diffText ?? "").split(/\r?\n/)) {
    if (cur && (oldLeft > 0 || newLeft > 0)) {
      if (line.startsWith("+") && newLeft > 0) {
        cur.added.push({ line: newLine++, text: line.slice(1) });
        newLeft--;
        continue;
      }
      if (line.startsWith("-") && oldLeft > 0) {
        cur.removed.push({ line: oldLine++, text: line.slice(1) });
        oldLeft--;
        continue;
      }
      if (line.startsWith(" ")) {
        if (oldLeft > 0) { oldLine++; oldLeft--; }
        if (newLeft > 0) { newLine++; newLeft--; }
        continue;
      }
      if (line.startsWith("\\ ")) continue; // "\ No newline at end of file"
      // Unexpected EOF / header break — reset remaining counts and fall through.
      oldLeft = 0;
      newLeft = 0;
    }
    if (line.startsWith("diff --git ")) {
      cur = null;
      pendingNew = false;
      pendingSrc = null;
      oldLeft = 0;
      newLeft = 0;
      continue;
    }
    if (line.startsWith("--- ")) {
      const src = line.slice(4).trim();
      pendingNew = src === "/dev/null";
      pendingSrc = pendingNew ? null : unquoteGitPath(src).replace(/\\/g, "/");
      continue;
    }
    if (line.startsWith("+++ ")) {
      const target = line.slice(4).trim();
      if (target === "/dev/null") {
        if (pendingSrc) {
          cur = files.get(pendingSrc) ?? { file: pendingSrc, isNew: false, isDeleted: true, added: [], removed: [] };
          cur.isDeleted = true;
          files.set(pendingSrc, cur);
        } else {
          cur = null;
        }
        pendingNew = false;
        pendingSrc = null;
        continue;
      }
      const file = unquoteGitPath(target).replace(/\\/g, "/");
      cur = files.get(file) ?? { file, isNew: false, isDeleted: false, added: [], removed: [] };
      if (pendingNew) {
        cur.isNew = true;
        pendingNew = false;
      }
      pendingSrc = null;
      files.set(file, cur);
      continue;
    }
    if (line.startsWith("@@ ") && cur) {
      const m = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (m) {
        oldLine = Number(m[1]);
        oldLeft = m[2] !== undefined ? Number(m[2]) : 1;
        newLine = Number(m[3]);
        newLeft = m[4] !== undefined ? Number(m[4]) : 1;
      }
      continue;
    }
  }
  return [...files.values()];
}

function listUntrackedFiles(root) {
  const out = git(root, ["-c", "core.quotePath=false", "ls-files", "--others", "--exclude-standard", "-z"]);
  if (!out) return [];
  return out
    .split("\0")
    .filter(Boolean)
    .map((f) => f.replace(/\\/g, "/"))
    .filter((f) => !f.split("/").some((s) => SKIP_DIRS.has(s)));
}

function countAssertions(entries, file) {
  let count = 0;
  const isPy = PY_EXT_RE.test(file);
  for (const { text } of entries) {
    if (!text || isCommentOnly(text, file)) continue;
    const code = stripInlineComment(maskStrings(text, file), file);
    const callMatches = code.match(ASSERTION_CALL_RE);
    if (callMatches) count += callMatches.length;
    if (isPy) {
      const pyMatches = code.match(PY_ASSERT_STMT_RE);
      if (pyMatches) count += pyMatches.length;
    }
  }
  return count;
}

const MUTATION_OPS = [
  { from: "===", to: "!==", re: /===/g },
  { from: "!==", to: "===", re: /!==/g },
  { from: "==", to: "!=", re: /(?<![=!<>])==(?!=)/g },
  { from: "!=", to: "==", re: /(?<![=!<>])!=(?!=)/g },
  { from: ">=", to: "<", re: />=/g },
  { from: "<=", to: ">", re: /<=/g },
  { from: "&&", to: "||", re: /&&/g },
  { from: "||", to: "&&", re: /\|\|/g },
  { from: "return true", to: "return false", re: /\breturn\s+true\b/g },
  { from: "return false", to: "return true", re: /\breturn\s+false\b/g },
];

function findLineMutation(lineText, file) {
  if (!lineText || lineText.includes(IGNORE_MARKER) || isCommentOnly(lineText, file)) return null;
  if (/^\s*(?:import|export\s+\*|from\s+\S+\s+import|package\s+|const\s+\w+\s*=\s*require\b)/.test(lineText)) return null;
  const code = stripInlineComment(maskStrings(lineText, file), file);
  for (const op of MUTATION_OPS) {
    op.re.lastIndex = 0;
    const m = op.re.exec(code);
    if (!m) continue;
    const idx = m.index;
    const len = m[0].length;
    const mutatedLine = `${lineText.slice(0, idx)}${op.to}${lineText.slice(idx + len)}`;
    if (mutatedLine !== lineText) return { from: m[0], to: op.to, mutatedLine };
  }
  return null;
}

function resolveCheckCmd(checkConfig) {
  if (!checkConfig || checkConfig === false) return "";
  const win = typeof checkConfig.windows === "string" ? checkConfig.windows.trim() : "";
  const base = typeof checkConfig.command === "string" ? checkConfig.command.trim() : "";
  return (windows && win) ? win : base;
}

async function runProjectCheck(root, checkConfig, env = {}, onKillRef = null) {
  const cmd = resolveCheckCmd(checkConfig);
  const limit = Math.min(Math.max(5, Number(checkConfig.timeoutSeconds) || 600), 120);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-mutate-"));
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
  if (onKillRef) onKillRef.kill = () => kill("SIGKILL");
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
      return { passed: false, timedOut: true };
    }
    return { passed: code === 0, timedOut: false };
  } finally {
    if (onKillRef) onKillRef.kill = null;
    for (const h of handles) { try { fs.closeSync(h); } catch { /* closed */ } }
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* best-effort */ }
  }
}

function replaceLinePreservingEol(originalText, lineNumber, replacement) {
  const parts = originalText.split(/(\r?\n)/);
  const targetIdx = (lineNumber - 1) * 2;
  if (targetIdx < 0 || targetIdx >= parts.length) return null;
  parts[targetIdx] = replacement;
  return parts.join("");
}

function validateConfig(cfg) {
  if (cfg === undefined || cfg === null || cfg === false) return null;
  if (typeof cfg !== "object" || Array.isArray(cfg)) return "testIntegrity must be an object or false";
  for (const key of ["forbidWeakening", "forbidSuppressions", "mutate"]) {
    if (cfg[key] !== undefined && typeof cfg[key] !== "boolean") return `testIntegrity.${key} must be a boolean`;
  }
  if (cfg.maxMutants !== undefined && (!Number.isInteger(cfg.maxMutants) || cfg.maxMutants < 1 || cfg.maxMutants > 20)) {
    return "testIntegrity.maxMutants must be an integer between 1 and 20";
  }
  if (cfg.minKillRate !== undefined && (typeof cfg.minKillRate !== "number" || !Number.isFinite(cfg.minKillRate) || cfg.minKillRate < 0 || cfg.minKillRate > 1)) {
    return "testIntegrity.minKillRate must be a number between 0 and 1";
  }
  if (cfg.ignore !== undefined && (!Array.isArray(cfg.ignore) || cfg.ignore.some((p) => typeof p !== "string" || !p.trim()))) {
    return "testIntegrity.ignore must be an array of non-empty glob strings";
  }
  return null;
}

function inferRoot() {
  const here = path.dirname(real(fileURLToPath(import.meta.url)));
  if (path.basename(here) === "hooks" && path.basename(path.dirname(here)) === ".claude") {
    return path.dirname(path.dirname(here));
  }
  return projectRoot(process.cwd());
}

/** Runs anti-reward-hacking diff integrity checks and optional diff-scoped mutation probing. */
export async function checkTestIntegrity(dir, { base = "HEAD", staged = false, mutate = false, maxMutants = null, env = {} } = {}) {
  const root = dir ? real(path.resolve(dir)) : inferRoot();
  const config = readConfig(root);
  if (config.error) return { status: "error", error: config.error, violations: [] };
  if (config.testIntegrity === false) return { status: "empty", violations: [] };

  const cfgErr = validateConfig(config.testIntegrity);
  if (cfgErr) return { status: "error", error: cfgErr, violations: [] };
  if (maxMutants !== null && maxMutants !== undefined) {
    if (!Number.isInteger(maxMutants) || maxMutants < 1 || maxMutants > 20) {
      return { status: "error", error: "--max-mutants must be an integer between 1 and 20", violations: [] };
    }
  }

  const cfg = config.testIntegrity && typeof config.testIntegrity === "object" ? config.testIntegrity : {};
  const forbidWeakening = cfg.forbidWeakening !== false;
  const forbidSuppressions = cfg.forbidSuppressions !== false;
  const doMutate = Boolean(mutate || cfg.mutate === true);
  const mutantCap = maxMutants ?? cfg.maxMutants ?? 6;
  const minKillRate = cfg.minKillRate ?? 0.5;
  const isIgnored = matcher(cfg.ignore ?? []);

  const cached = staged ? ["--cached"] : []; // what a commit would hold, not what lies in the folder
  const diffOut = git(root, ["-c", "core.quotePath=false", "diff", ...cached, "--no-renames", "--relative", "--no-prefix", "--unified=0", "--no-color", base, "--", "."]);
  if (diffOut === null) {
    return { status: "error", error: `git diff failed for base "${base}"`, violations: [] };
  }
  const records = parseUnifiedDiff(diffOut);
  const trackedSet = new Set(records.map((r) => r.file));

  // Also capture 0-byte deleted tracked files (which emit no ---/+++ hunks in unified diff).
  const deletedOut = git(root, ["-c", "core.quotePath=false", "diff", ...cached, "--no-renames", "--relative", "--name-only", "--diff-filter=D", "-z", base, "--", "."]);
  if (deletedOut) {
    for (const rawDel of deletedOut.split("\0")) {
      if (!rawDel) continue;
      const rel = rawDel.replace(/\\/g, "/");
      if (!trackedSet.has(rel)) {
        trackedSet.add(rel);
        records.push({ file: rel, isNew: false, isDeleted: true, added: [], removed: [] });
      }
    }
  }

  for (const rel of staged ? [] : listUntrackedFiles(root)) {
    if (trackedSet.has(rel) || isIgnored(rel)) continue;
    const full = path.join(root, rel);
    let body;
    try {
      const st = fs.statSync(full);
      if (!st.isFile() || st.size > (1 << 20)) continue;
      body = fs.readFileSync(full, "utf8");
    } catch { continue; }
    const added = body.split(/\r?\n/).map((text, idx) => ({ line: idx + 1, text }));
    records.push({ file: rel, isNew: true, isDeleted: false, added, removed: [] });
  }

  const violations = [];
  const mutableCandidatesByFile = [];

  for (const rec of records) {
    if (isIgnored(rec.file)) continue;
    if (rec.file.split("/").some((s) => SKIP_DIRS.has(s))) continue;
    const isTest = TEST_FILE_RE.test(rec.file);
    if (rec.isDeleted) {
      if (isTest && forbidWeakening) {
        const removedCount = countAssertions(rec.removed, rec.file);
        violations.push({
          rule: "test-file-deleted",
          file: rec.file,
          line: 1,
          message: `${rec.file} was deleted${removedCount ? ` (removed ${removedCount} assertion(s))` : ""}`,
        });
      }
      continue;
    }
    const isPy = PY_EXT_RE.test(rec.file);

    for (const { line, text } of rec.added) {
      if (!text || text.includes(IGNORE_MARKER)) continue;
      const masked = maskStrings(text, rec.file);
      if (isTest && forbidWeakening) {
        const codeOnly = stripInlineComment(masked, rec.file);
        if (SKIP_CALL_RE.test(codeOnly)) {
          violations.push({
            rule: "test-skip-added",
            file: rec.file,
            line,
            message: `${rec.file}:${line} introduces skipped/focused test directive`,
          });
        }
        if (!rec.isNew && (COMMENTED_ASSERT_CALL_RE.test(text) || (isPy && rec.removed.length > 0 && COMMENTED_PY_ASSERT_RE.test(text)))) {
          violations.push({
            rule: "test-assertion-weakened",
            file: rec.file,
            line,
            message: `${rec.file}:${line} comments out an assertion`,
          });
        }
      }
      if (forbidSuppressions) {
        for (const sup of BLANKET_SUPPRESSION_RES) {
          if (sup.re.test(masked)) {
            violations.push({
              rule: "lint-suppression-added",
              file: rec.file,
              line,
              message: `${rec.file}:${line} adds blanket suppression (${sup.name})`,
            });
            break;
          }
        }
      }
    }

    if (isTest && forbidWeakening && !rec.isNew) {
      const removedCount = countAssertions(rec.removed, rec.file);
      const addedCount = countAssertions(rec.added, rec.file);
      if (removedCount > 0 && addedCount < removedCount) {
        violations.push({
          rule: "test-assertion-weakened",
          file: rec.file,
          line: rec.added[0]?.line ?? rec.removed[0]?.line ?? 1,
          message: `${rec.file} reduces assertion count from ${removedCount} removed to ${addedCount} added`,
        });
      }
    }

    if (doMutate && !isTest && MUTABLE_SOURCE_RE.test(rec.file)) {
      const fileMutants = [];
      for (const { line, text } of rec.added) {
        const mut = findLineMutation(text, rec.file);
        if (mut) fileMutants.push({ file: rec.file, line, ...mut });
      }
      if (fileMutants.length) mutableCandidatesByFile.push(fileMutants);
    }
  }

  let mutation = null;
  if (doMutate) {
    if (!resolveCheckCmd(config.check)) {
      mutation = { tested: 0, killed: 0, survived: 0, killRate: 1, skipped: "no check command" };
    } else {
      const picked = [];
      let round = 0;
      while (picked.length < mutantCap) {
        let addedAny = false;
        for (const list of mutableCandidatesByFile) {
          if (round < list.length && picked.length < mutantCap) {
            picked.push(list[round]);
            addedAny = true;
          }
        }
        if (!addedAny) break;
        round++;
      }

      let killed = 0;
      const survivors = [];
      for (const m of picked) {
        const full = path.join(root, m.file);
        if (!fs.existsSync(full)) continue;
        const originalBuf = fs.readFileSync(full);
        const originalText = originalBuf.toString("utf8");
        const mutatedText = replaceLinePreservingEol(originalText, m.line, m.mutatedLine);
        if (mutatedText === null || mutatedText === originalText) continue;

        let restored = false;
        const killRef = { kill: null };
        const restore = () => {
          if (restored) return;
          restored = true;
          try { fs.writeFileSync(full, originalBuf); } catch { /* best-effort */ }
        };
        const onSig = () => { try { killRef.kill?.(); } catch { /* ignore */ } restore(); process.exit(1); };
        process.on("SIGINT", onSig);
        process.on("SIGTERM", onSig);
        try {
          fs.writeFileSync(full, Buffer.from(mutatedText, "utf8"));
          const res = await runProjectCheck(root, config.check, env, killRef);
          if (res.passed) survivors.push(m);
          else killed++;
        } finally {
          restore();
          process.off("SIGINT", onSig);
          process.off("SIGTERM", onSig);
        }
      }

      const tested = killed + survivors.length;
      const killRate = tested ? Number((killed / tested).toFixed(3)) : 1;
      mutation = { tested, killed, survived: survivors.length, killRate };
      if (tested > 0 && killRate < minKillRate) {
        for (const s of survivors) {
          violations.push({
            rule: "mutation-survived",
            file: s.file,
            line: s.line,
            message: `${s.file}:${s.line} mutant (${s.from} -> ${s.to}) survived the project check (kill rate ${Math.round(killRate * 100)}% < ${Math.round(minKillRate * 100)}%)`,
          });
        }
      }
    }
  }

  return {
    status: violations.length ? "fail" : "pass",
    violations,
    ...(mutation ? { mutation } : {}),
  };
}

async function runCli() {
  const { values: v } = parseArgs({
    options: {
      dir: { type: "string" },
      base: { type: "string", default: "HEAD" },
      mutate: { type: "boolean" },
      "max-mutants": { type: "string" },
      json: { type: "boolean" },
    },
  });
  const parsedMax = v["max-mutants"] !== undefined ? Number(v["max-mutants"]) : null;
  const res = await checkTestIntegrity(v.dir ? path.resolve(v.dir) : undefined, {
    base: v.base,
    mutate: Boolean(v.mutate),
    maxMutants: parsedMax,
  });
  if (v.json) {
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  } else if (res.status === "error") {
    process.stderr.write(`bieber-forge test-integrity error: ${res.error}\n`);
  } else if (res.status === "fail") {
    process.stderr.write(`bieber-forge test-integrity failed (${res.violations.length} violation${res.violations.length === 1 ? "" : "s"}):\n`);
    for (const x of res.violations) process.stderr.write(`- [${x.rule}] ${x.message}\n`);
  } else if (res.status === "pass") {
    const m = res.mutation ? ` (mutants: ${res.mutation.killed}/${res.mutation.tested} killed)` : "";
    process.stdout.write(`bieber-forge test-integrity: pass${m}\n`);
  }
  if (res.status === "error") process.exit(1);
  if (res.status === "fail") process.exit(2);
  process.exit(0);
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  runCli().catch((e) => { process.stderr.write(`bieber-forge test-integrity error: ${e.message}\n`); process.exit(1); });
}
