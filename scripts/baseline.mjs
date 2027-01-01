// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// What a professional project of a given size has, and what this one lacks. Read-only.
// `met` is true, false, or null when a script cannot tell and a person has to look.
//
//   node baseline.mjs [<project>] [--level trial|product|production]
import path from "node:path";
import { parseArgs } from "node:util";
import { docsMap } from "./docs-map.mjs";
import { envFiles } from "./env-files.mjs";
import { exists, forgeConfig, git, listFiles, main, print, readText } from "./lib.mjs";

export const LEVELS = ["trial", "product", "production"];
const ENV_USE = [
  /\bprocess\.env\.([A-Z][A-Z0-9_]*[A-Z0-9])/g, /\bprocess\.env\[["']([A-Z][A-Z0-9_]*[A-Z0-9])["']\]/g, /\bimport\.meta\.env\.([A-Z][A-Z0-9_]*[A-Z0-9])/g,
  /\bos\.environ(?:\.get\(|\[)\s*["']([A-Z][A-Z0-9_]*[A-Z0-9])["']/g, /\bos\.getenv\(\s*["']([A-Z][A-Z0-9_]*[A-Z0-9])["']/g, /\bos\.(?:Getenv|LookupEnv)\(\s*"([A-Z][A-Z0-9_]*[A-Z0-9])"/g,
  /\bgetenv\(\s*["']([A-Z][A-Z0-9_]*[A-Z0-9])["']/g, /\benv\(\s*["']([A-Z][A-Z0-9_]*[A-Z0-9])["']/g, /\benv::var(?:_os)?\(\s*"([A-Z][A-Z0-9_]*[A-Z0-9])"/g, /\bENV(?:\.fetch\(|\[)\s*["']([A-Z][A-Z0-9_]*[A-Z0-9])["']/g,
];
/** Set by the system or by a tool, so nobody has to hand them over. */
const ENV_KNOWN = /^(NODE_ENV|CI|HOME|PATH|USER|PWD|SHELL|TERM|TMPDIR|TEMP|TMP|LANG|DEBUG|NO_COLOR|FORCE_COLOR|MODE|DEV|PROD|SSR|BASE_URL|APPDATA|LOCALAPPDATA|USERPROFILE|GITHUB_\w+|CARGO_\w+|npm_\w+|CLAUDE\w*)$/;
const SOURCE = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte|php|java|kt|rs|go|py|rb|cs)$/i;
const TEST = /(^|\/)(tests?|__tests__|spec|e2e)\/|[._-](test|spec)\.|Tests?\.(java|php|cs|kt)$/i;
const DOC = /\.(md|mdx|adoc)$/i;
const EXAMPLE = /(^|\/)[^/]*\.env[^/]*\.(example|sample|template|dist)$|(^|\/)\.env\.(example|sample|template|dist)$|(^|\/)env\.example$/i;
const CI = /^\.github\/workflows\/.+\.ya?ml$|(^|\/)\.gitlab-ci\.yml$|(^|\/)Jenkinsfile[^/]*$|^\.circleci\/config\.yml$|^azure-pipelines\.yml$|^bitbucket-pipelines\.yml$/;
const LINT = /(^|\/)(\.?eslint(rc)?[^/]*|eslint\.config\.\w+|\.prettierrc[^/]*|prettier\.config\.\w+|biome\.jsonc?|tsconfig[^/]*\.json|\.?ruff\.toml|\.flake8|mypy\.ini|\.rubocop\.yml|phpstan\.neon[^/]*|pint\.json|\.php-cs-fixer[^/]*|\.golangci\.ya?ml|checkstyle[^/]*\.xml|\.editorconfig|rustfmt\.toml|\.rustfmt\.toml)$/i;

/** Libraries that somebody copied into the project say nothing about the project. */
export const COPIED = /(^|\/)(node_modules[^/]*|vendors?|third[_-]party|bower_components|dist|build)\//i;

/** Names of settings that the code reads: the first file, and whether the code has a value of its own for it. Never a value. */
export function envNames(dir, files) {
  const names = new Map();
  for (const f of files.filter((x) => SOURCE.test(x) && !TEST.test(x) && !/^\.claude\//.test(x) && !COPIED.test(x)).slice(0, 5000)) {
    const text = readText(path.join(dir, f));
    if (!text || text.length > 1e6) continue;
    for (const re of ENV_USE) for (const m of text.matchAll(re)) {
      if (ENV_KNOWN.test(m[1])) continue;
      const fallback = /^["'\])]*\s*(\?\?|\|\||\?:|,\s*(?!null\b|None\b|nil\b|["']{2})[^\s)]|\.unwrap_or)/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 40));
      const known = names.get(m[1]);
      if (!known) names.set(m[1], { file: f, fallback }); else if (fallback) known.fallback = true;
    }
  }
  return names;
}

/** Names of the keys in the example env files. */
export const exampleKeys = (dir, files) => new Set(files.filter((f) => EXAMPLE.test(f)).flatMap((f) => [...(readText(path.join(dir, f)) ?? "").matchAll(/^\s*#?\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/gm)].map((m) => m[1])));

/** The first document that has a heading about a subject, without the archive. */
function heading(dir, docs, re) {
  for (const f of docs) for (const m of (readText(path.join(dir, f)) ?? "").matchAll(/^#{1,4}\s+(.+)$/gm)) if (re.test(m[1])) return `${f}: "${m[1].trim().slice(0, 60)}"`;
  return null;
}

/** The first line of a document that mentions a subject which seldom has a heading of its own. */
function mention(dir, docs, re) {
  for (const f of docs) { const line = (readText(path.join(dir, f)) ?? "").split(/\r?\n/).find((l) => re.test(l)); if (line) return `${f}: "${line.trim().slice(0, 60)}"`; }
  return null;
}

export function baseline(dir, { files = listFiles(dir), map = docsMap(dir, { files }) } = {}) {
  const list = [];
  const add = (id, level, met, seen, want) => list.push({ id, level, met, seen, want });
  let config = {};
  try { config = forgeConfig(dir).config; } catch { /* the audit reports it */ }
  // A plan says what somebody wanted to do about backups, not that there are any.
  const docs = map.docs.filter((d) => ["entry", "doc", "standard"].includes(d.kind) && DOC.test(d.file) && !COPIED.test(d.file)).map((d) => d.file).sort((a, b) => a.split("/").length - b.split("/").length);
  const code = files.filter((f) => SOURCE.test(f) && !/^\.claude\//.test(f) && !COPIED.test(f));
  const own = files.filter((f) => !COPIED.test(f)).sort((a, b) => a.split("/").length - b.split("/").length);
  const readme = files.find((f) => /^readme(\.\w+)?$/i.test(f));
  const readmeText = readme ? readText(path.join(dir, readme)) ?? "" : "";

  add("readme", "trial", readme ? /^[ \t]*(```|~~~)|^ {4}\S|`[^`\n]+ [^`\n]+`/m.test(readmeText) : false, readme ? (/```|~~~|`[^`\n]+ [^`\n]+`/.test(readmeText) ? `${readme} names commands` : `${readme} names no command`) : "no README",
    "A README that brings a newcomer to a running project. Follow it once from a fresh clone.");
  add("check", "trial", Boolean(config.check?.command), config.check?.command ? `\`${config.check.command}\`` : "no check command in .claude/forge.json", "One command that proves that the project works.");
  const tracked = envFiles(dir).filter((e) => e.tracked && /^\.env(\.local|\..+\.local)?$/.test(path.posix.basename(e.file)));
  add("no-secrets", "trial", tracked.length === 0, tracked.length ? `tracked by git: ${tracked.map((e) => e.file).join(", ")}` : "git tracks no personal env file", "No secrets in git.");
  const used = envNames(dir, files);
  const keys = exampleKeys(dir, files);
  const told = used.size ? docs.slice(0, 100).map((f) => readText(path.join(dir, f)) ?? "").join("\n") : "";
  const missing = [...used].filter(([k, u]) => !u.fallback && !keys.has(k) && !told.includes(k)).map(([k]) => k);
  if (used.size) add("env-example", "trial", missing.length === 0, missing.length ? `${missing.length} of ${used.size} settings that the code reads have no default and stand in no example file or document: ${missing.slice(0, 6).join(", ")}${missing.length > 6 ? ", ..." : ""}` : `every setting without a default is named`, "An example env file with every name and no real value.");

  const tests = code.filter((f) => TEST.test(f)).length;
  add("tests", "product", tests > 0, `${tests} test files for ${code.length - tests} source files`, "Tests for the core of the product.");
  const builtIn = files.some((f) => /(^|\/)(Cargo\.toml|go\.mod)$/.test(f));
  const lint = own.find((f) => LINT.test(f) && !/\.editorconfig$/.test(f)) ?? own.find((f) => /(^|\/)(package\.json|pyproject\.toml|setup\.cfg)$/.test(f) && /"(eslintConfig|prettier|lint|typecheck)"|\[tool\.(ruff|black|mypy|pylint)/.test(readText(path.join(dir, f)) ?? ""));
  add("lint", "product", Boolean(lint) || builtIn, lint ?? (builtIn ? "comes with the language" : "no formatter, linter or type check found"), "A formatter and a linter or type check.");
  const ci = files.filter((f) => CI.test(f));
  const ciText = ci.map((f) => readText(path.join(dir, f)) ?? "").join("\n");
  const sameCheck = Boolean(config.check?.command) && (ciText.includes(config.check.command) || /forge-gate\.mjs\s+--ci/.test(ciText));
  add("ci", "product", ci.length === 0 ? false : sameCheck || null, ci.length ? (sameCheck ? `${ci[0]} runs the check` : `${ci[0]} exists. Does it run the same check?`) : "no CI configuration", "CI that runs the same check.");
  const changelog = files.find((f) => /^(changelog|history|releases)(\.\w+)?$/i.test(path.posix.basename(f)) && f.split("/").length <= 2);
  const tags = (git(dir, "tag", "--list") ?? "").split("\n").filter(Boolean).length;
  add("changelog", "product", Boolean(changelog) || tags > 0, changelog ?? (tags ? `${tags} tags` : "no changelog and no tags"), "A changelog or versions, so that everybody knows what runs where.");
  const decisions = docs.find((f) => /(^|\/)(adrs?|decisions?)(\/|[^/]*\.md$)/i.test(f)) ?? heading(dir, docs, /\bdecisions?\b|^decided\b/i);
  add("decisions", "product", Boolean(decisions), decisions ?? "no decision is written down", "Decisions with their reason.");

  // A script sees that it is written down, never that somebody tried it.
  for (const [id, re, want] of [
    ["deploy", /\bdeploy|\bhosting\b|\brunning it\b|\bgo(ing)? live\b|\binstall(ation)? on\b/i, "How it is deployed, by whom."],
    ["rollback", /\broll(ing)?[ -]?back\b|\bway back\b|\bgo(ing)? back\b/i, "The way back after a bad release, tried once."],
    ["logs", /^(?!.*\b(change|decisions?)\b).*\blogs?\b|\blogging\b|\bmonitoring\b|\balerting\b|\bobservability\b/i, "Where to look when something is wrong."],
    ["backup", /\bbackups?\b|\brestor(e|ing)\b/i, "What is backed up, and a restore that was tried."],
  ]) {
    const where = heading(dir, docs, re) ?? (id === "rollback" || id === "backup" ? mention(dir, docs, re) : null);
    add(id, "production", where ? null : false, where ? `${where}. Did somebody try it?` : "written down nowhere", want);
  }
  return list;
}

/** The points of a level that are not met and that nobody declined. */
export function missingPoints(list, setting) {
  const level = LEVELS.indexOf(setting?.level);
  if (level === -1) return [];
  return list.filter((p) => LEVELS.indexOf(p.level) <= level && p.met === false && !(p.id in (setting.declined ?? {})));
}

/** Validates forge.json -> baseline. Returns the fault or null. */
export function validateBaseline(b) {
  if (b === undefined || b === null || b === false) return null;
  if (typeof b !== "object" || Array.isArray(b)) return "baseline must be an object or false";
  if (!LEVELS.includes(b.level)) return `baseline.level must be one of ${LEVELS.join(", ")}`;
  if (b.declined !== undefined && (!b.declined || typeof b.declined !== "object" || Array.isArray(b.declined) || Object.values(b.declined).some((r) => typeof r !== "string" || !r.trim()))) return "baseline.declined must name a reason for each point";
  return null;
}

if (process.argv[1]?.endsWith("baseline.mjs")) main(() => {
  const { values, positionals } = parseArgs({ options: { level: { type: "string" } }, allowPositionals: true });
  const dir = path.resolve(positionals[0] ?? ".");
  if (values.level && !LEVELS.includes(values.level)) throw new Error(`--level must be one of ${LEVELS.join(", ")}`);
  const list = baseline(dir);
  const setting = forgeConfig(dir).config.baseline;
  const chosen = values.level ? { level: values.level, declined: setting?.declined } : setting;
  print({ level: chosen?.level ?? null, points: list, missing: missingPoints(list, chosen).map((p) => p.id), declined: setting?.declined ?? {} });
});
