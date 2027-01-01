// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Zero-dependency deterministic architecture fitness runner:
// enforces layer dependency boundaries, import-cycle freedom (noCycles), and maxFileLines.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import * as common from "./forge-common.mjs";

const { git, matcher, projectRoot, readConfig } = common;
const real = common.real ?? ((p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } });

const SKIP_DIRS = new Set([
  "node_modules", "vendor", ".git", "dist", "build", "target", "out", ".next", ".nuxt", ".output",
  ".turbo", ".gradle", ".venv", "venv", "__pycache__", "coverage", ".claude", ".idea", ".codegraph",
]);
const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|go|java|kt|php)$/i;
const JS_EXTS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

function listSourceFiles(root) {
  const out = git(root, ["ls-files", "-co", "--exclude-standard", "-z"]);
  if (out !== null) {
    return [...new Set(out.split("\0").filter(Boolean))]
      .map((f) => f.replace(/\\/g, "/"))
      .filter((f) => !f.split("/").some((s) => SKIP_DIRS.has(s)) && SOURCE_EXT.test(f) && fs.existsSync(path.join(root, f)));
  }
  const files = [];
  const walk = (rel) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p); }
      else if (e.isFile() && SOURCE_EXT.test(e.name)) files.push(p);
    }
  };
  walk("");
  return files;
}

const REGEX_PREV_KEYWORDS = new Set(["return", "throw", "case", "in", "of", "typeof", "void", "delete", "new", "yield", "await", "else", "do"]);
const REGEX_PREV_PUNCT = new Set(["(", "[", "{", ",", ";", ":", "=", "!", "?", "&", "|", "^", "~", "+", "-", "*", "%", ">"]);

/**
 * Lightweight JS/TS lexer that skips comments, string/template bodies, and regex literals,
 * emitting only real code tokens so static imports never false-positive on prose or swallow side-effect imports.
 */
function tokenizeJs(code) {
  const tokens = [];
  let i = 0;
  const n = code.length;
  const templateBraceDepths = [];

  const prevAllowsRegex = () => {
    const prev = tokens[tokens.length - 1];
    if (!prev) return true;
    if (prev.type === "punct") return REGEX_PREV_PUNCT.has(prev.value);
    if (prev.type === "id") return REGEX_PREV_KEYWORDS.has(prev.value);
    return false;
  };

  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && code[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n && !(code[i] === "*" && code[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const q = ch;
      i++;
      let val = "";
      while (i < n && code[i] !== q) {
        if (code[i] === "\\" && i + 1 < n) { val += code[i + 1]; i += 2; continue; }
        if (code[i] === "\n") break;
        val += code[i++];
      }
      if (code[i] === q) i++;
      tokens.push({ type: "str", value: val });
      continue;
    }
    if (ch === "`") {
      i++;
      while (i < n) {
        if (code[i] === "\\" && i + 1 < n) { i += 2; continue; }
        if (code[i] === "`") { i++; break; }
        if (code[i] === "$" && code[i + 1] === "{") {
          templateBraceDepths.push(0);
          i += 2;
          break;
        }
        i++;
      }
      tokens.push({ type: "tpl", value: "" });
      continue;
    }
    if (ch === "}" && templateBraceDepths.length) {
      const top = templateBraceDepths[templateBraceDepths.length - 1];
      if (top === 0) {
        templateBraceDepths.pop();
        i++;
        while (i < n) {
          if (code[i] === "\\" && i + 1 < n) { i += 2; continue; }
          if (code[i] === "`") { i++; break; }
          if (code[i] === "$" && code[i + 1] === "{") {
            templateBraceDepths.push(0);
            i += 2;
            break;
          }
          i++;
        }
        continue;
      }
      templateBraceDepths[templateBraceDepths.length - 1] = top - 1;
      tokens.push({ type: "punct", value: "}" });
      i++;
      continue;
    }
    if (ch === "{" && templateBraceDepths.length) {
      templateBraceDepths[templateBraceDepths.length - 1]++;
      tokens.push({ type: "punct", value: "{" });
      i++;
      continue;
    }
    if (ch === "/" && prevAllowsRegex()) {
      i++;
      let inClass = false;
      while (i < n) {
        if (code[i] === "\\" && i + 1 < n) { i += 2; continue; }
        if (code[i] === "[") inClass = true;
        else if (code[i] === "]") inClass = false;
        else if (code[i] === "/" && !inClass) { i++; break; }
        else if (code[i] === "\n") break;
        i++;
      }
      while (i < n && /[a-z]/i.test(code[i])) i++;
      tokens.push({ type: "regex", value: "" });
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let end = i + 1;
      while (end < n && /[A-Za-z0-9_$]/.test(code[end])) end++;
      tokens.push({ type: "id", value: code.slice(i, end) });
      i = end;
      continue;
    }
    tokens.push({ type: "punct", value: ch });
    i++;
  }
  return tokens;
}

function extractJsImports(code) {
  const toks = tokenizeJs(code);
  const specs = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    // require("...") or import("...")
    if (t.type === "id" && (t.value === "require" || t.value === "import") && toks[i + 1]?.type === "punct" && toks[i + 1].value === "(") {
      if (toks[i + 2]?.type === "str") specs.push(toks[i + 2].value);
      continue;
    }
    // Static import/export statements
    if (t.type === "id" && (t.value === "import" || t.value === "export")) {
      const prev = toks[i - 1];
      if (prev?.type === "punct" && prev.value === ".") continue; // property access like obj.import
      // Side-effect import: import "mod"
      if (t.value === "import" && toks[i + 1]?.type === "str") {
        specs.push(toks[i + 1].value);
        continue;
      }
      // Scan forward within this single import/export clause until ";" or a new statement boundary.
      let depth = 0;
      for (let j = i + 1; j < toks.length && j < i + 4096; j++) {
        const cur = toks[j];
        if (cur.type === "punct" && (cur.value === "{" || cur.value === "(" || cur.value === "[")) depth++;
        else if (cur.type === "punct" && (cur.value === "}" || cur.value === ")" || cur.value === "]")) depth = Math.max(0, depth - 1);
        else if (depth === 0 && cur.type === "punct" && cur.value === ";") break;
        else if (depth === 0 && cur.type === "id" && cur.value === "from" && toks[j + 1]?.type === "str") {
          specs.push(toks[j + 1].value);
          break;
        } else if (depth === 0 && cur.type === "id" && (cur.value === "import" || cur.value === "export" || cur.value === "const" || cur.value === "let" || cur.value === "var" || cur.value === "function" || cur.value === "class" || cur.value === "interface" || cur.value === "default")) {
          if (cur.value === "import" || cur.value === "export") break;
          if (t.value === "export" && j === i + 1) break; // e.g. `export const a = 1;` has no `from`
        }
      }
    }
  }
  return [...new Set(specs)];
}

function stripSimpleComments(code, ext) {
  if (ext === ".py") {
    return code
      .replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/g, (m) => m.replace(/[^\n]/g, " "))
      .replace(/#[^\n]*/g, "");
  }
  let stripped = code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, "");
  if (ext === ".go") {
    stripped = stripped.replace(/`[^`]*`/g, (m) => m.replace(/[^\n]/g, " "));
  }
  return stripped;
}

function extractRawImports(code, ext) {
  if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i.test(ext)) return extractJsImports(code);
  const clean = stripSimpleComments(code, ext);
  const specs = [];
  if (ext === ".py") {
    for (const m of clean.matchAll(/^\s*from\s+(\.+)\s+import\s+(?:\(([\s\S]*?)\)|([^\n#]+))/gm)) {
      const base = m[1];
      const names = (m[2] ?? m[3] ?? "").split(",");
      for (const item of names) {
        const name = item.trim().split(/\s+as\s+/)[0]?.trim();
        if (name && name !== "*") specs.push(`${base}${name}`);
      }
    }
    for (const m of clean.matchAll(/^\s*from\s+(\.*[A-Za-z0-9_][A-Za-z0-9_.]*)\s+import\b/gm)) {
      specs.push(m[1]);
    }
    for (const m of clean.matchAll(/^\s*import\s+([A-Za-z0-9_.,\s]+)/gm)) {
      for (const part of m[1].split(",")) {
        const mod = part.trim().split(/\s+as\s+/)[0]?.trim();
        if (mod) specs.push(mod);
      }
    }
  } else if (ext === ".go") {
    for (const m of clean.matchAll(/^\s*import\s+(?:[A-Za-z0-9_.]+\s+)?"([^"\n]+)"/gm)) specs.push(m[1]);
    for (const block of clean.matchAll(/^\s*import\s*\(([\s\S]*?)\)/gm)) {
      for (const m of block[1].matchAll(/(?:[A-Za-z0-9_.]+\s+)?"([^"\n]+)"/g)) specs.push(m[1]);
    }
  } else if (ext === ".java" || ext === ".kt") {
    for (const m of clean.matchAll(/^\s*import\s+(?:static\s+)?([A-Za-z0-9_.]+)/gm)) specs.push(m[1]);
  } else if (ext === ".php") {
    for (const m of clean.matchAll(/^\s*use\s+([A-Za-z0-9_\\]+)/gm)) specs.push(m[1]);
  }
  return [...new Set(specs)];
}

function readGoModule(root) {
  try {
    const body = fs.readFileSync(path.join(root, "go.mod"), "utf8");
    return body.match(/^\s*module\s+(\S+)/m)?.[1] ?? null;
  } catch { return null; }
}

/** Files of Java, Kotlin and PHP by name without ending, in the order of the set. Without it each import walks through every file. */
const nameIndex = new WeakMap();
function filesNamed(fileSet, name) {
  let index = nameIndex.get(fileSet);
  if (!index) {
    index = new Map();
    for (const f of fileSet) {
      const m = f.match(/([^/]+)\.(?:java|kt|php)$/);
      if (m) index.set(m[1], [...(index.get(m[1]) ?? []), f]);
    }
    nameIndex.set(fileSet, index);
  }
  return index.get(name) ?? [];
}

// Code that was copied in. It is called from everywhere, so it would stand above the code of the project.
const COPIED_PATH = /(^|\/)(vendors?|third[_-]?party|bower_components|node_modules[^/]*)\/|[.-]min\.[a-z]+$|\.bundle\.[a-z]+$|-\d+\.\d+(\.\d+)?\.js$/i;
const COPIED_TEXT = /^\s*(?:\/\*!|\/\/!|\/\*\*?\s*@license)|^.{5000}/;

function resolveImportTargets(spec, fromFile, fileSet, dirIndex, goModule) {
  const ext = path.extname(fromFile).toLowerCase();
  if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i.test(ext)) {
    if (!spec.startsWith(".") && !spec.startsWith("/")) return [];
    const rawBase = spec.startsWith("/")
      ? spec.replace(/^\/+/, "")
      : path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec));
    const stripped = rawBase.replace(/\/+$/, "");
    const base = stripped === "." ? "" : stripped;
    if (base && fileSet.has(base)) return [base];
    const noExt = base.replace(/\.(?:m?js|cjs|jsx)$/i, "");
    const indexPrefix = base ? `${base}/index` : "index";
    for (const candidate of [
      ...(base ? JS_EXTS.map((e) => `${base}${e}`) : []),
      ...(noExt ? JS_EXTS.map((e) => `${noExt}${e}`) : []),
      ...JS_EXTS.map((e) => `${indexPrefix}${e}`),
    ]) {
      if (fileSet.has(candidate)) return [candidate];
    }
    return base ? [base] : [];
  }
  if (ext === ".py") {
    let base;
    if (spec.startsWith(".")) {
      const dots = spec.match(/^\.+/)?.[0].length ?? 1;
      const rest = spec.slice(dots).replace(/\./g, "/");
      let dir = path.posix.dirname(fromFile);
      for (let k = 1; k < dots; k++) dir = path.posix.dirname(dir);
      base = rest ? path.posix.normalize(path.posix.join(dir, rest)) : dir;
    } else {
      base = spec.replace(/\./g, "/");
    }
    for (const candidate of [`${base}.py`, `${base}/__init__.py`]) {
      if (fileSet.has(candidate)) return [candidate];
    }
    return dirIndex.has(base) ? dirIndex.get(base).filter((f) => f.endsWith(".py")) : [];
  }
  if (ext === ".go") {
    if (goModule) {
      if (spec !== goModule && !spec.startsWith(`${goModule}/`)) return [];
      const sub = spec === goModule ? "." : spec.slice(goModule.length + 1);
      return (dirIndex.get(sub) ?? []).filter((f) => f.endsWith(".go"));
    }
    // Without go.mod, only match multi-segment module-like paths containing a dot in the first segment (domain/org/pkg).
    const parts = spec.split("/");
    if (parts.length < 2 || !parts[0].includes(".")) return [];
    for (let i = 1; i < parts.length; i++) {
      const sub = parts.slice(i).join("/");
      const found = (dirIndex.get(sub) ?? []).filter((f) => f.endsWith(".go"));
      if (found.length) return found;
    }
    return [];
  }
  if (ext === ".java" || ext === ".kt" || ext === ".php") {
    const slash = spec.replace(/[.\\]/g, "/");
    for (const f of filesNamed(fileSet, slash.slice(slash.lastIndexOf("/") + 1))) {
      if (f.endsWith(`/${slash}.java`) || f.endsWith(`/${slash}.kt`) || f.endsWith(`/${slash}.php`) || f === `${slash}.java` || f === `${slash}.php`) return [f];
    }
    return [];
  }
  return [];
}

export function validateArchConfig(arch) {
  if (arch === undefined || arch === null || arch === false) return null;
  if (typeof arch !== "object" || Array.isArray(arch)) return "arch must be an object or false";
  if (arch.maxFileLines !== undefined && (!Number.isInteger(arch.maxFileLines) || arch.maxFileLines < 1)) {
    return "arch.maxFileLines must be a positive integer";
  }
  if (arch.noCycles !== undefined && typeof arch.noCycles !== "boolean") {
    return "arch.noCycles must be a boolean";
  }
  if (arch.ignore !== undefined && (!Array.isArray(arch.ignore) || arch.ignore.some((p) => typeof p !== "string" || !p.trim()))) {
    return "arch.ignore must be an array of non-empty glob strings";
  }
  if (arch.layers !== undefined) {
    if (!Array.isArray(arch.layers)) return "arch.layers must be an array";
    for (const [idx, layer] of arch.layers.entries()) {
      if (!layer || typeof layer !== "object" || typeof layer.from !== "string" || !layer.from.trim() || !Array.isArray(layer.forbid) || !layer.forbid.length || layer.forbid.some((p) => typeof p !== "string" || !p.trim())) {
        return `arch.layers[${idx}] must have non-empty string "from" and non-empty string[] "forbid"`;
      }
      if (layer.allow !== undefined && (!Array.isArray(layer.allow) || layer.allow.some((p) => typeof p !== "string" || !p.trim()))) {
        return `arch.layers[${idx}].allow must be an array of non-empty strings`;
      }
    }
  }
  return null;
}

function findCycles(graph) {
  const color = new Map();
  const stack = [];
  const seenKeys = new Set();
  const cycles = [];

  const dfs = (node) => {
    color.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const state = color.get(next) ?? 0;
      if (state === 1) {
        const idx = stack.indexOf(next);
        const rawCycle = [...stack.slice(idx), next];
        const min = [...rawCycle.slice(0, -1)].sort()[0];
        const rot = rawCycle.slice(0, -1);
        const start = rot.indexOf(min);
        const norm = [...rot.slice(start), ...rot.slice(0, start), min];
        const key = norm.join(" -> ");
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          cycles.push(norm);
        }
      } else if (state === 0 && graph.has(next)) {
        dfs(next);
      }
    }
    stack.pop();
    color.set(node, 2);
  };

  for (const node of [...graph.keys()].sort()) {
    if ((color.get(node) ?? 0) === 0) dfs(node);
  }
  return cycles;
}

/**
 * Builds the resolved internal import graph and reverse-caller index for all source files in `root`.
 * Zero dependencies; reused by `scripts/forge-map.mjs` for blast-radius context packing.
 */
export function buildImportGraph(root, { ignore = [] } = {}) {
  const absRoot = real(path.resolve(root));
  const insideRoot = (rel) => {
    const rf = real(path.resolve(absRoot, rel));
    const back = path.relative(absRoot, rf);
    return Boolean(back) && !back.startsWith("..") && !path.isAbsolute(back);
  };
  const allFiles = listSourceFiles(absRoot).filter(insideRoot).sort();
  const isIgnored = matcher(ignore);
  const texts = new Map();
  const files = allFiles.filter((f) => {
    if (isIgnored(f) || COPIED_PATH.test(f)) return false;
    try { texts.set(f, fs.readFileSync(path.join(absRoot, f), "utf8")); } catch { return true; }
    return !/\.[cm]?js$/i.test(f) || !COPIED_TEXT.test(texts.get(f));
  });
  const fileSet = new Set(files);
  const dirIndex = new Map();
  for (const f of files) {
    const dir = path.posix.dirname(f);
    if (!dirIndex.has(dir)) dirIndex.set(dir, []);
    dirIndex.get(dir).push(f);
  }
  const goModule = readGoModule(absRoot);

  const importsByFile = new Map();
  const reverseCallersByFile = new Map();
  for (const f of files) {
    importsByFile.set(f, []);
    reverseCallersByFile.set(f, []);
  }

  for (const file of files) {
    const content = texts.get(file);
    if (content === undefined) continue;
    const ext = path.extname(file).toLowerCase();
    const rawImports = extractRawImports(content, ext);
    const resolved = [];
    for (const spec of rawImports) {
      const targets = resolveImportTargets(spec, file, fileSet, dirIndex, goModule);
      for (const target of targets) {
        if (!target || target === file || !fileSet.has(target)) continue;
        resolved.push(target);
      }
    }
    const unique = [...new Set(resolved)].sort();
    importsByFile.set(file, unique);
    for (const target of unique) {
      if (!reverseCallersByFile.has(target)) reverseCallersByFile.set(target, []);
      reverseCallersByFile.get(target).push(file);
    }
  }
  for (const [k, list] of reverseCallersByFile) {
    reverseCallersByFile.set(k, [...new Set(list)].sort());
  }
  return { files, importsByFile, reverseCallersByFile };
}

export function checkArchitecture(root, arch) {
  const err = validateArchConfig(arch);
  if (err) return { status: "error", error: err, filesScanned: 0, violations: [] };
  if (!arch) return { status: "empty", filesScanned: 0, violations: [] };

  const allFiles = listSourceFiles(root);
  const ignored = matcher(arch.ignore ?? []);
  const files = allFiles.filter((f) => !ignored(f));
  const fileSet = new Set(allFiles);
  const dirIndex = new Map();
  for (const f of allFiles) {
    const dir = path.posix.dirname(f);
    if (!dirIndex.has(dir)) dirIndex.set(dir, []);
    dirIndex.get(dir).push(f);
  }
  const goModule = readGoModule(root);

  const compiledLayers = (arch.layers ?? []).map((l) => ({
    from: matcher([l.from]),
    forbid: matcher(l.forbid),
    allow: matcher(l.allow ?? []),
    raw: l,
  }));

  const graph = new Map();
  const violations = [];
  const seenLayerViol = new Set();

  for (const file of files) {
    let content;
    try { content = fs.readFileSync(path.join(root, file), "utf8"); } catch { continue; }
    if (arch.maxFileLines) {
      const lines = content.replace(/\r?\n$/, "").split(/\r?\n/).length;
      if (lines > arch.maxFileLines) {
        violations.push({
          rule: "file-too-long",
          file,
          lines,
          limit: arch.maxFileLines,
          message: `${file} has ${lines} lines (limit: ${arch.maxFileLines})`,
        });
      }
    }
    const ext = path.extname(file).toLowerCase();
    const rawImports = extractRawImports(content, ext);
    const resolved = [];
    for (const spec of rawImports) {
      const targets = resolveImportTargets(spec, file, fileSet, dirIndex, goModule);
      for (const target of targets) {
        if (!target || target === file) continue;
        resolved.push(target);
        for (const layer of compiledLayers) {
          if (layer.from(file) && layer.forbid(target) && !layer.allow(target)) {
            const key = `${file}->${target}::${layer.raw.from}`;
            if (!seenLayerViol.has(key)) {
              seenLayerViol.add(key);
              violations.push({
                rule: "layer-violation",
                file,
                target,
                message: `${file} illegally imports ${target} (rule: ${layer.raw.from} forbids ${layer.raw.forbid.join(", ")})`,
              });
            }
          }
        }
      }
    }
    graph.set(file, [...new Set(resolved)]);
  }

  if (arch.noCycles) {
    for (const cycle of findCycles(graph)) {
      violations.push({
        rule: "circular-dependency",
        file: cycle[0],
        cycle,
        message: `Circular dependency: ${cycle.join(" -> ")}`,
      });
    }
  }

  return { status: violations.length ? "fail" : "pass", filesScanned: files.length, violations };
}

function inferRoot() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const inHooks = path.basename(scriptDir) === "hooks" && path.basename(path.dirname(scriptDir)) === ".claude";
  if (inHooks) return real(path.resolve(scriptDir, "../.."));
  return projectRoot(process.cwd());
}

function emit(payload, asJson) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }
  if (payload.status === "empty") {
    process.stdout.write("bieber-forge: no arch rules configured in forge.json.\n");
    return;
  }
  if (payload.status === "error") {
    process.stderr.write(`bieber-forge: ${payload.error}\n`);
    return;
  }
  if (payload.status === "pass") {
    process.stdout.write(`Architecture fitness: PASS (${payload.filesScanned} files scanned, 0 violations)\n`);
    return;
  }
  const lines = [`Architecture fitness: FAIL (${payload.violations.length} violation(s))`];
  for (const v of payload.violations.slice(0, 30)) lines.push(`- [${v.rule}] ${v.message}`);
  process.stdout.write(`${lines.join("\n")}\n`);
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const { values: v } = parseArgs({ options: { json: { type: "boolean" }, dir: { type: "string" } } });
  const root = v.dir ? real(path.resolve(v.dir)) : inferRoot();
  const config = readConfig(root);
  if (config?.error) {
    emit({ status: "error", error: `cannot read forge config: ${config.error}`, filesScanned: 0, violations: [] }, v.json);
    process.exit(1);
  }
  const result = checkArchitecture(root, config?.arch);
  emit(result, v.json);
  process.exit(result.status === "error" ? 1 : result.status === "fail" ? 2 : 0);
}
