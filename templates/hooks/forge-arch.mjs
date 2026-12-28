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

const { git, locate, matcher, projectRoot, readConfig } = common;
const real = common.real ?? ((p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } });

const SKIP_DIRS = new Set([
  "node_modules", "vendor", ".git", "dist", "build", "target", "out", ".next", ".nuxt", ".output",
  ".turbo", ".gradle", ".venv", "venv", "__pycache__", "coverage", ".claude", ".idea", ".codegraph",
]);
const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|go|java|kt|php)$/i;
const JS_EXTS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

const toPosix = (p) => p.split(path.sep).join("/");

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

/** Strips single-line and multi-line comments while preserving line count and avoiding string-embedded fake imports. */
function stripCommentsAndStrings(code, ext) {
  if (ext === ".py") {
    return code
      .replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/g, (m) => m.replace(/[^\n]/g, " "))
      .replace(/#[^\n]*/g, "");
  }
  // C-style languages (JS/TS/Go/Java/Kotlin/PHP): strip block and line comments without breaking URLs inside strings.
  let out = "";
  let i = 0;
  let mode = null; // null | "'" | '"' | "`" | "//" | "/*"
  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];
    if (mode === "//") {
      if (ch === "\n") { mode = null; out += "\n"; }
      i++;
      continue;
    }
    if (mode === "/*") {
      if (ch === "*" && next === "/") { mode = null; i += 2; continue; }
      if (ch === "\n") out += "\n";
      i++;
      continue;
    }
    if (mode) {
      out += ch;
      if (ch === "\\" && i + 1 < code.length) { out += next; i += 2; continue; }
      if (ch === mode) mode = null;
      i++;
      continue;
    }
    if (ch === "/" && next === "/") { mode = "//"; i += 2; continue; }
    if (ch === "/" && next === "*") { mode = "/*"; i += 2; continue; }
    if (ch === "'" || ch === '"' || ch === "`") { mode = ch; out += ch; i++; continue; }
    out += ch;
    i++;
  }
  return out;
}

function extractRawImports(code, ext) {
  const clean = stripCommentsAndStrings(code, ext);
  const specs = [];
  if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i.test(ext)) {
    // Only match statement-leading import/export or explicit require()/import() calls.
    const esm = /(?:^|[;\n])\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"'\n]+)["']/g;
    for (const m of clean.matchAll(esm)) specs.push(m[1]);
    const dyn = /\b(?:require|import)\s*\(\s*["']([^"'\n]+)["']\s*\)/g;
    for (const m of clean.matchAll(dyn)) specs.push(m[1]);
  } else if (ext === ".py") {
    for (const m of clean.matchAll(/^\s*from\s+(\.*[A-Za-z0-9_.]+)\s+import\b/gm)) specs.push(m[1]);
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

function resolveImport(spec, fromFile, fileSet, dirIndex) {
  const ext = path.extname(fromFile).toLowerCase();
  if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i.test(ext)) {
    if (!spec.startsWith(".") && !spec.startsWith("/")) return null;
    const base = spec.startsWith("/")
      ? spec.replace(/^\/+/, "")
      : path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec));
    if (fileSet.has(base)) return base;
    // Handle TS NodeNext importing `.js` pointing to `.ts`
    const noExt = base.replace(/\.(?:m?js|cjs|jsx)$/i, "");
    for (const candidate of [
      ...JS_EXTS.map((e) => `${base}${e}`),
      ...JS_EXTS.map((e) => `${noExt}${e}`),
      ...JS_EXTS.map((e) => `${base}/index${e}`),
    ]) {
      if (fileSet.has(candidate)) return candidate;
    }
    return base;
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
      if (fileSet.has(candidate)) return candidate;
    }
    return dirIndex.has(base) ? `${base}/` : null;
  }
  if (ext === ".go") {
    const parts = spec.split("/");
    for (let i = 0; i < parts.length; i++) {
      const sub = parts.slice(i).join("/");
      const found = dirIndex.get(sub);
      if (found) return found;
    }
    return null;
  }
  if (ext === ".java" || ext === ".kt" || ext === ".php") {
    const slash = spec.replace(/[.\\]/g, "/");
    for (const f of fileSet) {
      if (f.endsWith(`/${slash}.java`) || f.endsWith(`/${slash}.kt`) || f.endsWith(`/${slash}.php`) || f === `${slash}.java` || f === `${slash}.php`) return f;
    }
    return null;
  }
  return null;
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
  if (arch.ignore !== undefined && (!Array.isArray(arch.ignore) || arch.ignore.some((p) => typeof p !== "string"))) {
    return "arch.ignore must be an array of glob strings";
  }
  if (arch.layers !== undefined) {
    if (!Array.isArray(arch.layers)) return "arch.layers must be an array";
    for (const [idx, layer] of arch.layers.entries()) {
      if (!layer || typeof layer !== "object" || typeof layer.from !== "string" || !Array.isArray(layer.forbid) || !layer.forbid.length || layer.forbid.some((p) => typeof p !== "string")) {
        return `arch.layers[${idx}] must have string "from" and non-empty string[] "forbid"`;
      }
      if (layer.allow !== undefined && (!Array.isArray(layer.allow) || layer.allow.some((p) => typeof p !== "string"))) {
        return `arch.layers[${idx}].allow must be an array of strings`;
      }
    }
  }
  return null;
}

function findCycles(graph) {
  const color = new Map(); // 0=unvisited, 1=visiting, 2=done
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
    if (dir && dir !== "." && !dirIndex.has(dir)) dirIndex.set(dir, f);
  }

  const compiledLayers = (arch.layers ?? []).map((l) => ({
    from: matcher([l.from]),
    forbid: matcher(l.forbid),
    allow: matcher(l.allow ?? []),
    raw: l,
  }));

  const graph = new Map();
  const violations = [];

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
      const target = resolveImport(spec, file, fileSet, dirIndex);
      if (!target || target === file) continue;
      resolved.push(target);
      for (const layer of compiledLayers) {
        if (layer.from(file) && layer.forbid(target) && !layer.allow(target)) {
          violations.push({
            rule: "layer-violation",
            file,
            target,
            message: `${file} illegally imports ${target} (rule: ${layer.raw.from} forbids ${layer.raw.forbid.join(", ")})`,
          });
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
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
