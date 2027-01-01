// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Commands that a document names and the project no longer has. Read-only.
import fs from "node:fs";
import path from "node:path";
import { exists, git, readText } from "./lib.mjs";

/** Words that npm, yarn and the others understand without a script of that name. */
const NO_SCRIPT = /^(test|start|stop|restart|install|ci|env)$/;

/** Every line of code in a document: what stands in fences, and inline code with a space in it. */
export function codeLines(body) {
  const text = body.replace(/<!--[\s\S]*?-->/g, "");
  const lines = [];
  const prose = text.replace(/^[ \t]*(```|~~~)([^\n]*)\n([\s\S]*?)^[ \t]*\1/gm, (_, fence, lang, code) => {
    if (!/\b(diff|json|ya?ml|toml|mermaid|text)\b/.test(lang)) lines.push(...code.split(/\r?\n/));
    return "";
  });
  for (const m of prose.matchAll(/`([^`\n]*\s[^`\n]*)`/g)) lines.push(m[1]);
  return lines.map((l) => l.trim().replace(/^(\$|>)\s+/, "")).filter((l) => l && !l.startsWith("#"));
}

function scriptsOf(dir, files) {
  const npm = new Set();
  for (const f of files.filter((x) => /(^|\/)package\.json$/.test(x)).slice(0, 200)) {
    try { for (const s of Object.keys(JSON.parse((readText(path.join(dir, f)) ?? "").replace(/^\uFEFF/, "")).scripts ?? {})) npm.add(s); } catch { return null; /* a broken manifest is reported elsewhere */ }
  }
  return npm;
}

/** The targets of every Makefile, or null when one of them includes others or computes its targets. */
function targetsOf(dir, files) {
  const found = new Set();
  for (const f of files.filter((x) => /(^|\/)((GNU)?[Mm]akefile|[^/]+\.mk)$/.test(x)).slice(0, 50)) {
    const text = readText(path.join(dir, f)) ?? "";
    if (/^-?include\s/m.test(text) || /^[^\s#=]*[$%][^=]*:(?!=)/m.test(text)) return null;
    for (const m of text.matchAll(/^([^\s:#=][^:#=\n]*):(?!=)/gm)) for (const t of m[1].trim().split(/\s+/)) found.add(t);
  }
  return found;
}

/**
 * Commands in a document that cannot work any more: a script no package.json has, a make target no Makefile has,
 * a file to run that is gone. Only what is certain. Placeholders and other repositories are left out.
 */
export function deadCommands(dir, body, files) {
  const npm = scriptsOf(dir, files);
  const make = targetsOf(dir, files);
  const hasPackage = files.some((f) => /(^|\/)package\.json$/.test(f));
  const hasMake = files.some((f) => /(^|\/)(GNU)?[Mm]akefile$/.test(f));
  const dead = new Map();
  for (const line of codeLines(body)) {
    if (/[<>{}[\]…]|\.\.\.|\$\(/.test(line)) continue;
    let folder = "";
    for (const part of line.split(/\s*(?:&&|\|\||;|\|)\s*/)) {
      const cd = part.match(/^cd\s+"?([^"\s]+)"?$/);
      if (cd) { folder = path.posix.join(folder, cd[1]); continue; }
      const words = part.replace(/^(?:[A-Z_][A-Z0-9_]*=\S*\s+)+/, "").replace(/\s+#.*$/, "").split(/\s+/);
      const script = words.join(" ").match(/^(?:npm|pnpm|yarn|bun)\s+run\s+([\w:.-]+)(?=\s|$)/)?.[1];
      if (script && !script.startsWith("-") && hasPackage && npm && !npm.has(script) && !NO_SCRIPT.test(script)) dead.set(part, `no package.json has a script "${script}"`);
      if (words[0] === "make" && hasMake && make) {
        const target = words.slice(1).find((w) => !w.startsWith("-") && !w.includes("="));
        if (target && /^[\w.-]+$/.test(target) && !words.includes("-C") && !make.has(target)) dead.set(part, `no Makefile has a target "${target}"`);
      }
      if (/^(node|python3?|bash|sh|php|ruby)$/.test(words[0])) {
        const file = words.slice(1).find((w) => !w.startsWith("-"))?.replace(/^["']|["']$/g, "");
        if (!file || !/^[\w./-]+\/[\w.-]+\.(mjs|cjs|js|ts|py|sh|php|rb)$/.test(file) || file.startsWith("/") || words.includes("-m")) continue;
        const rel = path.posix.normalize(path.posix.join(folder, file));
        if (rel.startsWith("..") || exists(dir, rel) || fs.existsSync(path.resolve(dir, file)) || files.some((f) => f.endsWith(`/${path.posix.normalize(file)}`))) continue;
        // A first folder that is not here belongs to another project, and an ignored file is built first.
        if (!exists(dir, rel.split("/")[0]) || git(dir, "check-ignore", "-q", "--", rel) !== null) continue;
        dead.set(part, `${rel} does not exist`);
      }
    }
  }
  return [...dead].map(([command, reason]) => ({ command, reason }));
}
