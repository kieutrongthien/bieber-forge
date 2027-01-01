// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Moves documents and corrects the Markdown links from and to them. Overwrites nothing, deletes nothing, commits nothing.
// Checks everything first: if one file cannot move, none does.
//
//   node docs-move.mjs [--dir <project>] [--to <folder>] [--dry-run] <file>... [<file>=<new path>]...
//
// Without --to the files go to the archive of the project, docs/archive/.
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { places } from "../templates/hooks/forge-work.mjs";
import { exists, forgeConfig, git, listFiles, main, posix, print, readText } from "./lib.mjs";

const DOC = /\.mdx?$/i;
const MENTIONS = 40;
const clean = (p) => path.posix.normalize(posix(p)).replace(/^\.\//, "");

/** Calls edit(target) for each link target in the text. Code blocks and inline code are left as they are. */
function eachLink(text, edit) {
  let fence = null;
  return text.split("\n").map((line) => {
    const mark = line.match(/^\s*(?:>\s*)*(`{3,}|~{3,})/)?.[1];
    if (fence) { if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null; return line; }
    if (mark) { fence = mark; return line; }
    const swap = (whole, before, target) => before + edit(target);
    return line.split(/((`+)(?!`).*?[^`]\2(?!`))/).filter((_, i) => i % 3 !== 2).map((part, i) => (i % 2 ? part : part
      .replace(/(\]\(\s*<)([^<>]+)(?=>)/g, swap)
      .replace(/(\]\(\s*)([^<>()\s]+(?:\([^()\s]*\)[^<>()\s]*)*)(?=[\s)])/g, swap)
      .replace(/^(\s{0,3}\[[^\]]+\]:\s*)([^<>\s]+)/, swap))).join("");
  }).join("\n");
}

export function docsMove(dir, wanted, { to, dryRun = false } = {}) {
  const root = git(dir, "rev-parse", "--show-toplevel");
  if (root === null) throw new Error("this is not a git repository, so a move has no way back. Run git init and commit first.");
  const folder = clean(to ?? places(forgeConfig(dir).config).archive);
  const files = listFiles(dir);
  const known = new Set(files);
  const moves = new Map();
  const wrong = [];
  for (const w of wanted) {
    const at = known.has(clean(w)) ? -1 : w.indexOf("=");
    const from = clean(at < 0 ? w : w.slice(0, at));
    const goal = at < 0 ? `${folder}/${path.posix.basename(from)}` : clean(w.slice(at + 1));
    if (from === goal) continue;
    if (!known.has(from)) wrong.push(`${from}: no such document`);
    else if (!DOC.test(from) || !DOC.test(goal)) wrong.push(`${from}: only .md and .mdx files are moved`);
    else if (goal.startsWith("../") || path.posix.isAbsolute(goal) || path.win32.isAbsolute(goal)) wrong.push(`${goal}: lies outside the project`);
    else if (git(path.join(dir, path.posix.dirname(from)), "rev-parse", "--show-toplevel") !== root) wrong.push(`${from}: belongs to another repository`);
    else if (exists(dir, goal) || [...moves.values()].some((g) => g.toLowerCase() === goal.toLowerCase())) wrong.push(`${from}: ${goal} is taken. Give it a name with ${from}=<new path>`);
    else moves.set(from, goal);
  }
  if (wrong.length) throw new Error(`nothing was moved.\n${wrong.map((x) => `- ${x}`).join("\n")}`);

  const now = (f) => moves.get(f) ?? f;
  const left = new Set(files.filter((f) => !moves.has(f)).concat([...moves.values()]).flatMap((f) => f.split("/").map((_, i, all) => all.slice(0, i + 1).join("/"))));
  const edits = [];
  const broken = [];
  for (const file of files.filter((f) => DOC.test(f))) {
    const text = readText(path.join(dir, file));
    if (text === null) continue;
    let count = 0;
    const next = eachLink(text, (target) => {
      const [, ref, rest] = target.match(/^([^#?]*)(.*)$/s);
      if (!ref || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(ref)) return target;
      let plain = ref;
      try { plain = decodeURIComponent(ref); } catch { /* as written */ }
      const fromRoot = plain.startsWith("/");
      const old = clean(fromRoot ? plain.slice(1) : path.posix.join(path.posix.dirname(file), plain)).replace(/\/$/, "");
      if (old.startsWith("../") || !exists(dir, old)) return target; // outside, or broken before
      const goal = now(old);
      if (goal === old && !left.has(old) && !known.has(old) && old !== "." && [...moves.keys()].some((f) => f.startsWith(`${old}/`))) broken.push({ file: now(file), link: target });
      if (goal === old && (fromRoot || !moves.has(file))) return target;
      let fresh = fromRoot ? `/${goal}` : path.posix.relative(path.posix.dirname(now(file)), goal) || ".";
      if (plain.endsWith("/")) fresh += "/";
      if (!fromRoot && plain.startsWith("./") && !fresh.startsWith(".")) fresh = `./${fresh}`;
      if (plain !== ref || (/\s/.test(fresh) && !/\s/.test(ref))) fresh = encodeURI(fresh).replace(/[()#?]/g, encodeURIComponent);
      if (fresh === ref) return target;
      count++;
      return fresh + rest;
    });
    if (count) edits.push({ file: now(file), links: count, next });
  }

  if (!dryRun) {
    const done = [];
    const rename = (from, goal) => {
      fs.mkdirSync(path.dirname(path.join(dir, goal)), { recursive: true });
      // A file that git does not track yet moves too. git mv would refuse it.
      if (git(dir, "ls-files", "--error-unmatch", "--", from) === null) fs.renameSync(path.join(dir, from), path.join(dir, goal));
      else if (git(dir, "mv", "--", from, goal) === null) throw new Error(`git could not move ${from} to ${goal}`);
    };
    try { for (const [from, goal] of moves) { rename(from, goal); done.push([goal, from]); } } catch (e) {
      for (const [goal, from] of done.reverse()) rename(goal, from);
      throw new Error(`nothing was moved. ${e.message}`);
    }
    for (const e of edits) fs.writeFileSync(path.join(dir, e.file), e.next);
  }

  const result = { dryRun, moved: [...moves].map(([from, goal]) => ({ from, to: goal })), linksCorrected: edits.map(({ file, links }) => ({ file, links })), linksToEmptiedFolders: broken };
  if (dryRun) return result;
  // Paths in code, in settings or between backticks: a person or an agent decides, because they can be history.
  const own = new Set([...moves.keys(), ...moves.values()]);
  const found = moves.size ? git(dir, "grep", "-nIF", "--untracked", ...[...moves.keys()].flatMap((f) => ["-e", f])) ?? "" : "";
  const mentions = found.split("\n").filter((l) => l && !own.has(l.split(":")[0])).map((l) => l.slice(0, 200));
  return { ...result, stillNamed: mentions.slice(0, MENTIONS), ...(mentions.length > MENTIONS ? { stillNamedInAll: mentions.length } : {}) };
}

if (process.argv[1]?.endsWith("docs-move.mjs")) main(() => {
  const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { dir: { type: "string" }, to: { type: "string" }, "dry-run": { type: "boolean" } } });
  if (!positionals.length) throw new Error("name the documents to move: docs-move.mjs [--dir <project>] [--to <folder>] [--dry-run] <file>... [<file>=<new path>]...");
  print(docsMove(path.resolve(v.dir ?? "."), positionals, { to: v.to, dryRun: v["dry-run"] }));
});
