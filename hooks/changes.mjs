// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// What the session changed, and what else in the project depends on it. Reads only, and only what git knows.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { git, readConfig } from "../templates/hooks/forge-common.mjs";

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const CODE = /\.(m?[jt]sx?|c[jt]s|vue|svelte|astro|py|rb|php|java|kt|kts|scala|groovy|go|rs|cs|fs|swift|m|mm|c|h|cc|cpp|hpp|dart|ex|exs|erl|clj|lua|pl|r|jl|gd|sql|sh|ps1|html?|twig|erb|css|scss|less)$/i;
const TEST = /(^|\/)(tests?|specs?|__tests__|e2e)\/|[._-](test|spec)s?\.[^/]+$|(^|\/)test_[^/]+\.py$|(Test|Tests|Spec|IT)\.(java|kt|cs|php|scala|swift)$/;
const NOT_OURS = /(^|\/)(node_modules|vendor|dist|build|target|out|coverage|\.next|\.nuxt|\.output|\.venv|venv)\/|\.min\.|(^|\/)([^/]*[-.]lock(\.\w+)?|package-lock\.json|go\.sum)$/;
const RULES = /^(README|AGENTS|CLAUDE|ARCHITECTURE|DESIGN)\.md$|^\.claude\/(project-brief|work\/[^/]+)\.md$|^docs?\/([^/]+\/)?[^/]+\.mdx?$/i;
const NOT_RULES = /change-?log|licen[cs]e|contributing|code_of_conduct|security\.md/i;

export const isCode = (f) => CODE.test(f) && !NOT_OURS.test(f);
export const isTest = (f) => TEST.test(f);

/** Switched off for one machine (BIEBER_FORGE=off) or one project ("rules" or "secondLook": false in .claude/forge.json). */
export function off(dir, part) {
  return /^(off|0|false)$/i.test(process.env.BIEBER_FORGE ?? "") || readConfig(dir)[part] === false;
}

/** One small file for each session, outside the project. */
export function memory(session = "none") {
  const dir = path.join(os.tmpdir(), `bieber-forge-${os.userInfo().username}`);
  const file = path.join(dir, `${crypto.createHash("sha1").update(String(session)).digest("hex").slice(0, 16)}.json`);
  return {
    read() { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } },
    write(state) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(file, JSON.stringify(state)); },
  };
}

const list = (text) => (text ?? "").split("\0").filter(Boolean);

function id(file) {
  try {
    const s = fs.lstatSync(file);
    if (!s.isFile()) return "other";
    return s.size > 1 << 20 ? `${s.size}:${s.mtimeMs}` : crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex");
  } catch { return "gone"; }
}

const topOf = (dir) => git(dir, ["rev-parse", "--show-toplevel"])?.trim() ?? null;
const touched = (top, head) => [...new Set([...list(git(top, ["diff", "--name-only", "--no-renames", "-z", head])), ...list(git(top, ["ls-files", "-o", "--exclude-standard", "-z"]))])];

/** The commit and the files that were already changed, so that somebody else's open work is not taken for the agent's. */
export function baseline(dir) {
  const top = topOf(dir);
  if (!top) return null;
  const head = git(top, ["rev-parse", "--verify", "-q", "HEAD"])?.trim() || EMPTY_TREE;
  return { top, head, dirty: Object.fromEntries(touched(top, head).slice(0, 2000).map((f) => [f, id(path.join(top, f))])) };
}

/** Code files that changed since the baseline, with the lines that went and came. Null outside a repository. */
export function changes(dir, base) {
  const top = topOf(dir);
  if (!top) return null;
  const known = base?.top === top && git(top, ["cat-file", "-e", base.head]) !== null ? base : { head: git(top, ["rev-parse", "--verify", "-q", "HEAD"])?.trim() || EMPTY_TREE, dirty: {} };
  const all = touched(top, known.head).filter((f) => known.dirty[f] !== id(path.join(top, f)));
  const before = new Set(list(git(top, ["ls-tree", "-r", "--name-only", "-z", known.head])));
  const files = all.filter(isCode).slice(0, 200).map((file) => {
    if (!before.has(file)) return { file, isNew: true, gone: [], came: read(path.join(top, file)).split("\n").filter((l) => l.trim()) };
    const diff = (git(top, ["diff", "--no-renames", "-U0", known.head, "--", file]) ?? "").split("\n");
    const side = (c) => diff.filter((l) => l[0] === c && !l.startsWith(c.repeat(3))).map((l) => l.slice(1)).filter((l) => l.trim());
    return { file, isNew: false, gone: side("-"), came: side("+") };
  });
  return { top, all, files, id: crypto.createHash("sha1").update(all.map((f) => `${f} ${id(path.join(top, f))}`).join("\n")).digest("hex") };
}

function read(file) { try { return fs.statSync(file).size > 1 << 20 ? "" : fs.readFileSync(file, "utf8"); } catch { return ""; } }

const quote = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const grep = (top, args) => list(git(top, ["grep", "-lIz", "--untracked", ...args])).filter((f) => !NOT_OURS.test(f));

/** Files that import, include or name `file`. A guess from text: good enough to look, not to decide. */
export function usersOf(top, file) {
  const parts = file.split("/");
  let name = parts.at(-1).replace(/(\.d)?\.[^.]+$/, "");
  if (/^(index|main|mod|lib|__init__)$/.test(name)) name = parts.at(-2) ?? "";
  if (name.length < 2) return [];
  const n = quote(name);
  const found = grep(top, ["-E", "-e", `['"/.]${n}(\\.[A-Za-z]+)?['"]`, "-e", `^[[:space:]]*(from|import|use|using|include|require|#include|mod|@import)[^;]*[^[:alnum:]_]${n}([^[:alnum:]_]|$)`]);
  // In these languages a file is a type, used by its name and often without an import.
  if (/\.(java|kt|cs|php|scala|swift|vue|svelte|gd)$/.test(file) && /^[A-Z]\w{3,}$/.test(name)) found.push(...grep(top, ["-w", "-F", "-e", name]));
  return [...new Set(found)].filter((f) => f !== file && isCode(f)).sort();
}

const COMMON = new Set("async await break catch class const continue default delete else export extends false finally from function import instanceof interface lambda none null private protected public raise require return self static string super switch this throw true type typeof undefined union value void while with yield number boolean object array length name data item items list result error index".split(" "));
const words = (lines) => new Set(lines.join("\n").match(/[A-Za-z_][A-Za-z0-9_]{3,}/g) ?? []);

/** Names the change took away, which files outside the change still use. */
export function staleNames(top, files) {
  const came = words(files.flatMap((f) => f.came));
  const changed = new Set(files.map((f) => f.file));
  const gone = [...words(files.flatMap((f) => f.gone.filter((l) => !/^\s*(\/\/|\*|#|--)/.test(l))))].filter((w) => !came.has(w) && !COMMON.has(w.toLowerCase()));
  const result = [];
  for (const name of gone.slice(0, 40)) {
    if (files.some((f) => new RegExp(`\\b${name}\\b`).test(read(path.join(top, f.file))))) continue;
    const where = grep(top, ["-w", "-F", "-e", name]).filter((f) => !changed.has(f) && !NOT_RULES.test(f));
    if (where.length && where.length <= 12) result.push({ name, where });
    if (result.length === 5) break;
  }
  return result;
}

const calls = (lines) => { const n = new Map(); for (const [, name] of lines.join("\n").matchAll(/([A-Za-z_][A-Za-z0-9_]{2,})\s*\(/g)) if (!COMMON.has(name.toLowerCase())) n.set(name, (n.get(name) ?? 0) + 1); return n; };

/** Functions the change calls less often than before, although they still exist and other files still call them. */
export function avoidedCalls(top, files) {
  const code = files.filter((f) => !isTest(f.file) && !f.isNew);
  const gone = calls(code.flatMap((f) => f.gone)), came = calls(files.flatMap((f) => f.came));
  const changed = new Set(files.map((f) => f.file));
  const result = [];
  for (const [name, n] of [...gone].slice(0, 40)) {
    if ((came.get(name) ?? 0) >= n) continue;
    // Only functions of the project: something has to define or export the name.
    const defined = grep(top, ["-E", "-e", `(function|const|let|var|def|func|fn|sub|static|public|private|protected|export)[^=(]*[^[:alnum:]_]${name}[[:space:]]*[=(<:]`]);
    if (!defined.length) continue;
    const where = grep(top, ["-E", "-e", `(^|[^[:alnum:]_])${name}[[:space:]]*\\(`]).filter((f) => !changed.has(f) && !isTest(f) && isCode(f));
    if (where.length && where.length <= 12) result.push({ name, where });
    if (result.length === 3) break;
  }
  return result;
}

/** Documents that can hold a rule about the work. */
export const documents = (top) => list(git(top, ["ls-files", "-z", "-co", "--exclude-standard"])).filter((f) => RULES.test(f) && !NOT_RULES.test(f)).sort((a, b) => /brief|work\//.test(b) - /brief|work\//.test(a)).slice(0, 8);
