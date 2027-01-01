// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Which documents a project has, whether anything leads to them, and what became of its plans. Read-only.
// The status of a plan is a suggestion with its reason. A person decides, and nothing is ever deleted.
//
//   node docs-map.mjs [--dir <project>] [--json] [--all]
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { boxes, isMerged, mainBranch, places, statusOf } from "../templates/hooks/forge-work.mjs";
import { forgeConfig, git, listFiles, main, print, readText } from "./lib.mjs";

const DAY = 86400e3;
const ENTRY = ["AGENTS.md", "CLAUDE.md", "CLAUDE.local.md", ".claude/CLAUDE.md", "GEMINI.md", "README.md"];
const STANDARD = /^(readme|changelog|changes|history|license|licence|notice|contributing|code_of_conduct|security|support|authors|maintainers|governance)\b/i;
const TOOL_FOLDER = /(^|\/)\.[^/]+\/|(^|\/)SKILL\.md$|^(agents|commands)\//;
const TEST_DATA = /(^|\/)(tests?|__tests__|fixtures?|__fixtures__|testdata|examples?|samples?|evals?[\w-]*|templates?)\//i;
const ARCHIVE = /(^|\/)(_?archived?|old|done|completed|history)\//i;
const PLAN_FOLDER = /(^|\/)(plans?|specs?|todos?|tasks?|superpowers|openspec|rfcs?|proposals?)\//i;
const PLAN_WORD = /(^|[^a-z])(plan|plans|spec|specs|todo|todos|tasks|backlog|progress|prd|proposal|checklist|milestones?)([^a-z]|$)/i;
const WITH_ENDING = /\.[a-z][a-z0-9]{0,5}$/i;

/** What a document is. A plan is work to do, a doc is something that should be true now. */
export function kindOf(file, text, { work, archive }) {
  const name = path.posix.basename(file);
  if (file.startsWith(`${archive}/`) || ARCHIVE.test(file)) return "archive";
  if (file.startsWith(`${work}/`)) return STANDARD.test(name) ? "standard" : "work";
  if (ENTRY.includes(file)) return "entry";
  if (TOOL_FOLDER.test(file)) return "tool";
  if (TEST_DATA.test(file)) return "sample";
  if (STANDARD.test(name)) return "standard";
  if (/^(project-brief|architecture|design-system|roadmap)\.mdx?$/i.test(name)) return "doc";
  if (PLAN_FOLDER.test(file)) return "plan";
  // A name alone is weak: "pricing-plans.md" may describe the product.
  const { open, ticked } = boxes(text);
  if (PLAN_WORD.test(name.replace(/\.mdx?$/i, "")) && (open + ticked || statusOf(text).status)) return "plan";
  return open >= 5 ? "plan" : "doc";
}

/** Documents and folders that a text names: links, imports, and paths in inline code. */
function named(file, text) {
  const base = path.posix.dirname(file);
  const found = new Set();
  for (const m of text.matchAll(/\]\(<?([^)#>\s]+)|`([^`\s]+)`|(?:^|\s)@([\w./~-]+\.md)\b|^\s*\[[^\]]+\]:\s*(\S+)/gm)) {
    let ref = m[1] ?? m[2] ?? m[3] ?? m[4];
    if (/^[a-z]+:/i.test(ref)) continue;
    try { ref = decodeURIComponent(ref); } catch { /* as written */ }
    ref = ref.replace(/^\.\//, "").replace(/^\/+/, "");
    found.add(path.posix.normalize(path.posix.join(base, ref))).add(path.posix.normalize(ref));
  }
  return found;
}

/** Follows what the entry files name. A folder that is named leads to the documents directly in it. */
function reachable(docs, texts) {
  const inFolder = new Map();
  for (const d of docs) inFolder.set(path.posix.dirname(d), [...(inFolder.get(path.posix.dirname(d)) ?? []), d]);
  const seen = new Set(docs.filter((d) => ENTRY.includes(d)));
  const queue = [...seen];
  const visit = (d) => { if (!seen.has(d)) { seen.add(d); queue.push(d); } };
  while (queue.length) {
    const d = queue.shift();
    for (const ref of named(d, texts.get(d))) {
      if (texts.has(ref)) visit(ref);
      for (const inside of inFolder.get(ref.replace(/\/$/, "")) ?? []) if (ref !== "." && ref !== "") visit(inside);
    }
  }
  return seen;
}

/** One pass over the whole history: when each file appeared, and when it was last changed. Newest commit first. */
function history(dir) {
  const files = new Map();
  const out = git(dir, "-c", "core.quotePath=false", "log", "--format=%x01%ct", "--name-only", "--relative", "--no-renames", "--", ".");
  let time = 0;
  for (const line of (out ?? "").split("\n")) {
    if (line[0] === "\x01") { time = Number(line.slice(1)) * 1000; continue; }
    if (!line) continue;
    const f = files.get(line);
    if (f) { f.first = time; f.times.push(time); } else files.set(line, { first: time, last: time, times: [time] });
  }
  return files;
}

/**
 * Files with an ending that a plan names. Plans are full of examples, so lines that say "Create: `path`" win,
 * and without them a file counts only when its first folder is one of this project.
 */
function filesInPlan(text, folders) {
  const told = text.split(/\r?\n/).filter((l) => /^\s*[-*]?\s*\**(create|new file|add)\**:/i.test(l)).join("\n");
  const list = pathsIn(told);
  if (list.length >= 2) return list;
  const any = pathsIn(text);
  const known = any.filter((f) => folders.has(f.split("/")[0]));
  return known.length ? known : any;
}

function pathsIn(text) {
  const list = new Set();
  for (const m of text.matchAll(/`([^`\s]+)`/g)) {
    const f = m[1].replace(/:\d+(?:-\d+)?$/, "").replace(/^\.?\//, "");
    if (f.includes("/") && WITH_ENDING.test(f) && /^[\w.@()[\]/-]+$/.test(f) && !/\.mdx?$/i.test(f) && !f.startsWith("../")) list.add(f);
  }
  return [...list];
}

/** Suggests open, done, dropped or unclear for one plan, with the reason in words. */
export function judge(text, { planned, log, exists, folders = new Set(), branchMerged = null, moved = () => false, now }) {
  const { raw, status } = statusOf(text);
  const { open, ticked } = boxes(text);
  const days = Math.round((now - planned) / DAY);
  if (status === "dropped") return ["dropped", `it says "${raw.slice(0, 60)}"`];
  if (status === "done") return ["done", `it says "${raw.slice(0, 60)}"`];
  const files = filesInPlan(text, folders);
  const was = files.map((f) => ({ there: exists(f), log: log.get(f) }));
  const old = (x) => x.log && x.log.first < planned;
  const fresh = was.filter((x) => !old(x));
  const built = fresh.filter((x) => x.there || x.log).length;
  // Ticked boxes stay ticked when the work is taken out again.
  const gone = files.filter((f, i) => fresh.includes(was[i]) && !was[i].there && was[i].log && !moved(f)).length;
  if (gone && gone * 2 > built) return ["unclear", `${gone} of ${fresh.length} new files it names were built and removed again, the commit that did it may say why`];
  if (ticked && !open) return ["done", `all ${ticked} boxes are ticked`];
  const changed = was.filter((x) => old(x) && x.log.times.some((t) => t > planned)).length;
  if (branchMerged) return ["done", `its branch ${branchMerged} is merged`];
  if (fresh.length >= 2 && built / fresh.length >= 0.8) return ["done", `${built} of ${fresh.length} new files it names were built`];
  if (ticked && open) return [days > 60 ? "unclear" : "open", `${ticked} of ${ticked + open} boxes ticked, ${days} days old`];
  if (fresh.length >= 2 && built) return [days > 60 ? "unclear" : "open", `${built} of ${fresh.length} new files it names were built, ${days} days old`];
  if (fresh.length >= 2 && days > 60) return ["dropped", `none of the ${fresh.length} new files it names were built in ${days} days`];
  if (days <= 14) return ["open", `it is ${days} days old${status ? ` and says "${raw.slice(0, 40)}"` : ""}`];
  if (changed) return ["unclear", `${changed} of ${was.length - fresh.length} files it names were changed since, which proves nothing`];
  return ["unclear", status ? `it says "${raw.slice(0, 40)}", ${days} days old` : `nothing in it or in git says so, ${days} days old`];
}

export function docsMap(dir, { now = Date.now(), files = listFiles(dir) } = {}) {
  const config = forgeConfig(dir).config;
  const where = places(config);
  const names = files.filter((f) => /\.mdx?$/i.test(f));
  const texts = new Map(names.map((f) => [f, readText(path.join(dir, f)) ?? ""]));
  const leads = reachable(names, texts);
  const docs = names.map((file) => ({ file, kind: kindOf(file, texts.get(file), where), tokens: Math.ceil(Buffer.byteLength(texts.get(file)) / 4) }));
  const plans = docs.filter((d) => d.kind === "plan");
  const log = plans.length ? history(dir) : new Map();
  const here = new Set(files);
  const folders = new Set([...files, ...log.keys()].filter((f) => f.includes("/")).map((f) => f.split("/")[0]));
  const baseNames = new Set(files.map((f) => path.posix.basename(f)));
  const branch = mainBranch(dir, config);
  for (const d of docs) {
    if (d.kind === "doc" || d.kind === "plan") d.reachable = leads.has(d.file);
    if (d.kind !== "plan") continue;
    const text = texts.get(d.file);
    const planned = log.get(d.file)?.first ?? fs.statSync(path.join(dir, d.file)).mtimeMs;
    const own = text.match(/^\**Branch:?\**:?\s*`?([\w./-]+)/mi)?.[1];
    const merged = own && branch && own !== branch && git(dir, "rev-parse", "--verify", "--quiet", `refs/heads/${own}`) !== null
      && git(dir, "rev-parse", own) !== git(dir, "rev-parse", branch) && isMerged(dir, own, branch) ? own : null;
    [d.status, d.reason] = judge(text, { planned, log, exists: (f) => here.has(f), folders, branchMerged: merged, moved: (f) => baseNames.has(path.posix.basename(f)), now });
    d.openBoxes = boxes(text).open;
    d.says = statusOf(text).status;
  }
  return { places: where, entry: docs.filter((d) => d.kind === "entry").map((d) => d.file), docs };
}

/** Folders with plans. Files in the home for work or in the archive are in order and do not count. */
export const planFolders = (map) => [...new Set(map.docs.filter((d) => d.kind === "plan").map((d) => path.posix.dirname(d.file)))].sort();

function render(map, all) {
  const of = (kind) => map.docs.filter((d) => d.kind === kind);
  const plans = of("plan");
  const sum = (list) => list.reduce((s, d) => s + d.tokens, 0).toLocaleString("en-US");
  const lost = map.docs.filter((d) => d.kind === "doc" && !d.reachable);
  const limit = all ? Infinity : 12;
  const cut = (list, line) => [...list.slice(0, limit).map(line), ...(list.length > limit ? [`- and ${list.length - limit} more: --all shows them`] : [])];
  const lines = [
    `Entry files: ${map.entry.join(", ") || "none"}`,
    `Documents: ${of("doc").length} (${sum(of("doc"))} tokens), of which nothing leads to ${lost.length}`,
    `Open work in ${map.places.work}/: ${of("work").length}. Archive: ${of("archive").length}`,
    `Plans elsewhere: ${plans.length} in ${planFolders(map).length} folder(s) (${sum(plans)} tokens)`,
  ];
  for (const status of ["open", "unclear", "done", "dropped"]) {
    const list = plans.filter((d) => d.status === status);
    if (list.length) lines.push("", `Probably ${status} (${list.length}):`, ...cut(list, (d) => `- ${d.file}: ${d.reason}`));
  }
  if (lost.length) lines.push("", "Nothing leads to:", ...cut(lost, (d) => `- ${d.file}`));
  return lines.join("\n");
}

if (process.argv[1]?.endsWith("docs-map.mjs")) main(() => {
  const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { dir: { type: "string" }, json: { type: "boolean" }, all: { type: "boolean" } } });
  const map = docsMap(path.resolve(v.dir ?? positionals[0] ?? "."));
  if (v.json) print(map);
  else process.stdout.write(`${render(map, v.all)}\n`);
});
