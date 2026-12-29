// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Zero-dependency Repo Map & Blast-Radius Context Packer.
// Reuses forge-arch's multi-language import graph to produce a token-budgeted map of
// focus files, public export signatures, inbound callers (blast radius), and direct dependencies.
//
//   node scripts/forge-map.mjs --dir <project> [--paths "src/api/**,tests/api/**"]
//        [--files "src/a.js,src/b.js"] [--depth 1] [--max-tokens 1200] [--json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildImportGraph } from "../templates/hooks/forge-arch.mjs";
import { main, print } from "./lib.mjs";

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const normPath = (p) => String(p ?? "").replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/\/+$/, "");
const estimateTokens = (text) => Math.ceil(Buffer.byteLength(text, "utf8") / 4);

function globBody(str) {
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (str.startsWith("**/", i)) { out += "(?:.*/)?"; i += 2; continue; }
    if (str.startsWith("**", i)) { out += ".*"; i += 1; continue; }
    if (ch === "*") { out += "[^/]*"; continue; }
    if (ch === "?") { out += "[^/]"; continue; }
    if (ch === "{") {
      const close = str.indexOf("}", i);
      if (close !== -1) {
        const alts = str.slice(i + 1, close).split(",").map((s) => globBody(s));
        out += `(?:${alts.join("|")})`;
        i = close;
        continue;
      }
    }
    out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return out;
}

function compilePatterns(patterns) {
  return (patterns ?? [])
    .map(normPath)
    .filter(Boolean)
    .map((clean) => new RegExp(clean.includes("/") ? `^${globBody(clean)}(?:/.*)?$` : `(?:^|/)${globBody(clean)}(?:/.*)?$`));
}

function splitTopLevelCommas(raw) {
  const parts = [];
  let cur = "";
  let depth = 0;
  for (const ch of String(raw ?? "")) {
    if (ch === "{") depth++;
    else if (ch === "}" && depth > 0) depth--;
    if (ch === "," && depth === 0) { parts.push(cur); cur = ""; }
    else cur += ch;
  }
  parts.push(cur);
  return parts;
}

function stripCommentsForSymbols(content, ext) {
  if (ext === ".py") {
    return content
      .replace(/("""[\s\S]*?"""|'''[\s\S]*?''')/g, (m) => m.replace(/[^\n]/g, " "))
      .replace(/^[ \t]*#.*$/gm, "");
  }
  // Remove block comments and line comments outside simple strings.
  let out = "";
  let quote = null;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const next = content[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < content.length) { out += content[i + 1]; i++; continue; }
      if (ch === quote || (ch === "\n" && quote !== "`")) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; out += ch; continue; }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < content.length && !(content[i] === "*" && content[i + 1] === "/")) {
        if (content[i] === "\n") out += "\n";
        i++;
      }
      i++;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < content.length && content[i] !== "\n") i++;
      if (content[i] === "\n") out += "\n";
      continue;
    }
    out += ch;
  }
  return out;
}

const trimSig = (s) => s.replace(/\s+/g, " ").trim().slice(0, 90);

/** Extracts concise public/exported symbol signatures across JS/TS, Python, Go, Java, Kotlin, and PHP. */
export function extractExports(content, ext) {
  const normExt = String(ext ?? "").toLowerCase();
  const clean = stripCommentsForSymbols(String(content ?? ""), normExt);
  const syms = [];
  const add = (sig) => {
    const t = trimSig(sig);
    if (t && !syms.includes(t)) syms.push(t);
  };

  if (/^\.(?:js|mjs|cjs|ts|tsx|jsx|mts|cts)$/.test(normExt)) {
    for (const m of clean.matchAll(/^\s*export\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z0-9_$]+)\s*(\([^)]*\))?/gm)) {
      add(`fn ${m[1]}${m[2] ?? "()"}`);
    }
    for (const m of clean.matchAll(/^\s*export\s+(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z0-9_$]+)/gm)) {
      add(`class ${m[1]}`);
    }
    for (const m of clean.matchAll(/^\s*export\s+(?:const|let|var)\s+([A-Za-z0-9_$]+)/gm)) {
      add(`const ${m[1]}`);
    }
    for (const m of clean.matchAll(/^\s*export\s+(?:interface|type|enum)\s+([A-Za-z0-9_$]+)/gm)) {
      add(`type ${m[1]}`);
    }
    for (const m of clean.matchAll(/^\s*(?:module\.)?exports\.([A-Za-z0-9_$]+)\s*=/gm)) {
      add(m[1]);
    }
    for (const m of clean.matchAll(/^\s*module\.exports\s*=\s*\{([^}]+)\}/gm)) {
      for (const name of m[1].split(",").map((s) => s.trim().split(":")[0].trim()).filter((x) => /^[A-Za-z0-9_$]+$/.test(x))) {
        add(name);
      }
    }
  } else if (normExt === ".py") {
    const pub = [];
    const priv = [];
    for (const m of clean.matchAll(/^(?:async\s+)?def\s+([A-Za-z0-9_]+)\s*(\([^)]*\))?/gm)) {
      (m[1].startsWith("_") ? priv : pub).push(`def ${m[1]}${m[2] ?? "()"}`);
    }
    for (const m of clean.matchAll(/^class\s+([A-Za-z0-9_]+)/gm)) {
      (m[1].startsWith("_") ? priv : pub).push(`class ${m[1]}`);
    }
    for (const s of (pub.length ? pub : priv)) add(s);
  } else if (normExt === ".go") {
    for (const m of clean.matchAll(/^func\s+(?:\([^)]*\)\s*)?([A-Z][A-Za-z0-9_]*)\s*(\([^)]*\))?/gm)) {
      add(`func ${m[1]}${m[2] ?? "()"}`);
    }
    for (const m of clean.matchAll(/^type\s+([A-Z][A-Za-z0-9_]*)\s+(?:struct|interface)\b/gm)) {
      add(`type ${m[1]}`);
    }
  } else if (normExt === ".java") {
    for (const m of clean.matchAll(/\bpublic\s+(?:abstract\s+|final\s+|static\s+)*(?:class|interface|enum|record)\s+([A-Za-z0-9_]+)/g)) {
      add(`class ${m[1]}`);
    }
    for (const m of clean.matchAll(/\bpublic\s+(?:static\s+|final\s+|synchronized\s+)*[\w<>\[\], ?]+\s+([A-Za-z0-9_]+)\s*(\([^)]*\))/g)) {
      if (!/^(?:if|for|while|switch|catch|return)$/.test(m[1])) add(`${m[1]}${m[2]}`);
    }
  } else if (normExt === ".kt") {
    for (const m of clean.matchAll(/^\s*(?!private\b|protected\b|internal\b)(?:public\s+)?(?:data\s+|sealed\s+|enum\s+|open\s+|abstract\s+|value\s+|inner\s+)*(?:class|interface|object)\s+([A-Za-z0-9_]+)/gm)) {
      add(`class ${m[1]}`);
    }
    for (const m of clean.matchAll(/^\s*(?!private\b|protected\b|internal\b)(?:public\s+)?(?:suspend\s+|inline\s+|operator\s+|infix\s+|override\s+|open\s+)*fun\s+(?:<[^>]+>\s+)?([A-Za-z0-9_]+)\s*(\([^)]*\))?/gm)) {
      add(`fun ${m[1]}${m[2] ?? "()"}`);
    }
  } else if (normExt === ".php") {
    for (const m of clean.matchAll(/^\s*(?:abstract\s+|final\s+|readonly\s+)*(?:class|interface|trait|enum)\s+([A-Za-z0-9_]+)/gm)) {
      add(`class ${m[1]}`);
    }
    for (const m of clean.matchAll(/^\s*(?!private\b|protected\b)(?:public\s+)?(?:static\s+)?function\s+([A-Za-z0-9_]+)\s*(\([^)]*\))?/gm)) {
      add(`fn ${m[1]}${m[2] ?? "()"}`);
    }
  }

  return syms.slice(0, 12);
}

/**
 * Builds a compact, token-budgeted Repo Map & Blast-Radius context block for focus paths/files.
 */
export function buildRepoMap(dir, { paths = [], files = [], depth = 1, maxTokens = 1200 } = {}) {
  const root = real(path.resolve(dir || "."));
  const clampedDepth = Math.min(2, Math.max(0, Number.isInteger(depth) ? depth : 1));
  const tokenCap = Math.max(80, Number.isFinite(maxTokens) ? maxTokens : 1200);
  const { files: allFiles, importsByFile, reverseCallersByFile } = buildImportGraph(root);
  const allSet = new Set(allFiles);

  const focusSet = new Set();
  const pathRegexes = compilePatterns(paths);
  if (pathRegexes.length) {
    for (const f of allFiles) {
      if (pathRegexes.some((re) => re.test(f))) focusSet.add(f);
    }
  }
  for (const raw of files ?? []) {
    const rel = normPath(raw);
    if (rel && allSet.has(rel)) focusSet.add(rel);
  }
  // When no focus paths/files match or were specified, fall back to top high-fan-in hub files.
  if (!focusSet.size && allFiles.length) {
    const hubs = [...allFiles]
      .sort((a, b) => (reverseCallersByFile.get(b)?.length ?? 0) - (reverseCallersByFile.get(a)?.length ?? 0) || a.localeCompare(b))
      .slice(0, 10);
    for (const h of hubs) focusSet.add(h);
  }

  const focusFiles = [...focusSet].sort();
  const blastSet = new Set();
  let frontier = [...focusFiles];
  for (let d = 0; d < clampedDepth; d++) {
    const nextFrontier = [];
    for (const f of frontier) {
      for (const caller of reverseCallersByFile.get(f) ?? []) {
        if (!focusSet.has(caller) && !blastSet.has(caller)) {
          blastSet.add(caller);
          nextFrontier.push(caller);
        }
      }
    }
    frontier = nextFrontier;
    if (!frontier.length) break;
  }
  const blastRadius = [...blastSet].sort();

  const depSet = new Set();
  for (const f of focusFiles) {
    for (const dep of importsByFile.get(f) ?? []) {
      if (allSet.has(dep) && !focusSet.has(dep) && !blastSet.has(dep)) depSet.add(dep);
    }
  }
  const directDeps = [...depSet].sort();

  const symbolCache = new Map();
  const getSymbols = (rel) => {
    if (symbolCache.has(rel)) return symbolCache.get(rel);
    if (!allSet.has(rel)) { symbolCache.set(rel, []); return []; }
    let syms = [];
    try {
      const full = path.resolve(root, rel);
      const realFull = real(full);
      const back = path.relative(root, realFull);
      if (back && !back.startsWith("..") && !path.isAbsolute(back)) {
        const content = fs.readFileSync(realFull, "utf8");
        syms = extractExports(content, path.extname(rel).toLowerCase());
      }
    } catch { /* ignore unreadable */ }
    symbolCache.set(rel, syms);
    return syms;
  };

  const formatEntry = (rel, includeCallers) => {
    const syms = getSymbols(rel);
    const callers = includeCallers ? (reverseCallersByFile.get(rel) ?? []) : [];
    const symStr = syms.length ? `: ${syms.join(", ")}` : "";
    const callStr = callers.length
      ? ` [called by: ${callers.slice(0, 5).join(", ")}${callers.length > 5 ? `, +${callers.length - 5}` : ""}]`
      : "";
    return `- \`${rel}\`${symStr}${callStr}`;
  };

  const sections = [
    { title: "Focus files", list: focusFiles, includeCallers: true },
    { title: "Inbound callers (blast radius)", list: blastRadius, includeCallers: false },
    { title: "Direct dependencies", list: directDeps, includeCallers: false },
  ];

  const totalCandidates = focusFiles.length + blastRadius.length + directDeps.length;
  const lines = [];
  const entries = [];
  let includedCount = 0;
  // Reserve ~14 tokens for the omission trailer so we never exceed tokenCap even when truncating.
  const trailerReserve = 16;

  for (const sec of sections) {
    if (!sec.list.length) continue;
    const header = `### ${sec.title}`;
    const candidateHeader = [...lines, ...(lines.length ? [""] : []), header].join("\n");
    if (estimateTokens(candidateHeader) + trailerReserve > tokenCap) break;

    const secLines = [];
    for (const rel of sec.list) {
      const line = formatEntry(rel, sec.includeCallers);
      const nextText = [...lines, ...(lines.length ? [""] : []), header, ...secLines, line].join("\n");
      const remaining = totalCandidates - (includedCount + 1);
      const needed = estimateTokens(nextText) + (remaining > 0 ? trailerReserve : 0);
      if (needed > tokenCap) break;
      secLines.push(line);
      entries.push({
        file: rel,
        role: sec.title,
        exports: getSymbols(rel),
        callers: reverseCallersByFile.get(rel) ?? [],
      });
      includedCount++;
    }
    if (secLines.length) {
      if (lines.length) lines.push("");
      lines.push(header, ...secLines);
    }
    if (secLines.length < sec.list.length) break;
  }

  const omitted = Math.max(0, totalCandidates - includedCount);
  if (omitted > 0) {
    lines.push(`- (+${omitted} more file${omitted === 1 ? "" : "s"} omitted to fit ${tokenCap}-token budget)`);
  }

  const markdown = lines.join("\n");
  return {
    filesScanned: allFiles.length,
    focusFiles,
    blastRadius,
    directDeps,
    entries,
    omitted,
    estimatedTokens: estimateTokens(markdown),
    markdown,
  };
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  main(() => {
    const { values: v } = parseArgs({
      options: {
        dir: { type: "string", default: "." },
        paths: { type: "string" },
        files: { type: "string" },
        depth: { type: "string", default: "1" },
        "max-tokens": { type: "string", default: "1200" },
        json: { type: "boolean" },
      },
    });
    const splitCsv = (s) => (s ? splitTopLevelCommas(s).map((x) => x.trim()).filter(Boolean) : []);
    const res = buildRepoMap(v.dir, {
      paths: splitCsv(v.paths),
      files: splitCsv(v.files),
      depth: Number(v.depth),
      maxTokens: Number(v["max-tokens"]),
    });
    if (v.json) print(res);
    else process.stdout.write(`${res.markdown}\n`);
  });
}
