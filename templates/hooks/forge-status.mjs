// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Where are we? Computed from git and the work files, so nobody has to keep a status page up to date.
//
//   node .claude/hooks/forge-status.mjs [--json] [--dir <project>]
//     --claim <work file>      say that this session works on it, so that other tools and worktrees see it
//     --release [<work file>]  say that it no longer does. Claims also end by themselves
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { checkState, git, locate, projectRoot, readConfig } from "./forge-common.mjs";
import { gateInstalled } from "./forge-gate.mjs";
import { ago, claim, isMerged, isMine, isOpen, mainBranch, missedChanges, places, readChanges, readClaims, readWork, release, who, workElsewhere } from "./forge-work.mjs";

const MAX_BYTES = 1600; // about 400 tokens
const DAY = 86400e3;
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const cap = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 3).trimEnd()}...`);

/** The changed files below `root`, also new ones. */
export function changedFiles(root) {
  const parts = (git(root, ["status", "--porcelain=v1", "-z", "-uall", "--", "."]) ?? "").split("\0");
  const prefix = (git(root, ["rev-parse", "--show-prefix"]) ?? "").trim();
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].length < 4) continue;
    const f = parts[i].slice(3);
    if (/[RC]/.test(parts[i].slice(0, 2))) i++; // the old name follows as its own record
    files.push(f.startsWith(prefix) ? f.slice(prefix.length) : f);
  }
  return files.filter((f) => f && f !== ".claude/HANDOFF.md");
}

/** The handoff that the loop and the milestones use. Null when it says that nothing is open. */
function readHandoff(root) {
  let text;
  try { text = fs.readFileSync(path.join(root, ".claude", "HANDOFF.md"), "utf8"); } catch { return null; }
  const field = (name) => text.match(new RegExp(`^${name}:[ \\t]*(.+)$`, "mi"))?.[1].trim() ?? "";
  const state = field("State");
  if (!state || /^(idle|none)\b/i.test(state) || state.includes("[FILL:")) return null;
  const next = text.match(/^##\s+Exact Next Step\s*\r?\n([\s\S]*?)(?=^##\s|(?![\s\S]))/mi)?.[1] ?? "";
  return { state, slice: field("Slice"), next: next.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/).map((l) => l.trim().replace(/^[-*]\s+/, "")).filter(Boolean).join(" ") };
}

function branches(root, main, current) {
  if (!main) return [];
  const out = git(root, ["for-each-ref", "--sort=-committerdate", "--count=12", "--no-merged", main, "--format=%(refname:short)%09%(committerdate:unix)", "refs/heads"]) ?? "";
  return out.split("\n").filter(Boolean).map((l) => l.split("\t")).filter(([name]) => name !== current && !isMerged(root, name, main))
    .map(([name, time]) => ({ name, time: Number(time) * 1000, commits: Number((git(root, ["rev-list", "--count", `${main}..${name}`]) ?? "0").trim()) }));
}

/** Files that are changed here and, at the same time, in another worktree. */
function collisions(root, place, mine) {
  if (!mine.length) return [];
  const found = [];
  const trees = (git(root, ["worktree", "list", "--porcelain"]) ?? "").split("\n").filter((l) => l.startsWith("worktree ")).map((l) => real(l.slice(9))).filter((t) => t !== place.top);
  for (const tree of trees.slice(0, 8)) {
    const there = path.join(tree, path.relative(place.top, root));
    if (!fs.existsSync(there)) continue;
    const files = changedFiles(there).filter((f) => mine.includes(f));
    if (files.length) found.push({ tree, files });
  }
  return found;
}

const rank = (w, branch) => (w.branch && w.branch === branch ? 0 : w.status === "draft" ? 2 : 1);

/** Everything that is open. `quick` leaves out what needs many git commands. */
export function readStatus(root, { me = who(), now = Date.now(), quick = false } = {}) {
  const config = readConfig(root);
  const place = locate(root);
  const dirty = place ? changedFiles(root) : [];
  const newer = place ? workElsewhere(root, config, dirty) : [];
  const here = readWork(root, config);
  const work = [...here.filter((w) => !newer.some((n) => n.file === w.file)), ...newer.filter((n) => !n.gone && (isOpen(n) || here.some((w) => w.file === n.file)))];
  const claims = readClaims(root, place, now);
  const { work: workDir, archive } = places(config);
  const main = place ? mainBranch(root, config) : null;
  const branch = place ? (git(root, ["branch", "--show-current"]) ?? "").trim() || "detached" : null;
  const problems = [];
  if (config.error) problems.push(`${config.error}, so the settings of this project are not used.`);
  if (place && config.gate !== false && fs.existsSync(path.join(root, ".claude/hooks/forge-gate.mjs")) && !gateInstalled(root, place)) problems.push("Git does not run the gate of this project in this clone. Run: node .claude/hooks/forge-gate.mjs --install");
  const changes = readChanges(root);
  for (const n of newer.filter((x) => x.gone && here.some((w) => w.file === x.file))) problems.push(`${n.file} is gone on ${n.elsewhere.branch}, so it is probably finished there. The copy here is older.`);
  for (const w of work) {
    if (w.elsewhere) continue; // its own branch says what is wrong with it
    if (isOpen(w)) for (const c of missedChanges(w, changes)) problems.push(`${w.file} was agreed before ${c.reqs.filter((r) => w.reqs.includes(r)).join(", ")} changed on ${c.date}. Compare it with ${c.file}, then write "change of ${c.date}" into its decisions.`);
    if (!isOpen(w)) { problems.push(`${w.file} is ${w.status}. Move it to ${archive}/ with one line about its result.`); continue; }
    if (!w.status) problems.push(`${w.file} has no "Status:" line. Is it open?`);
    else if (w.checks && w.seen === w.checks) problems.push(`${w.file}: every check is ticked, but it is still open.`);
    else if (!w.next && w.status !== "draft") problems.push(`${w.file} has no next step under "## Now".`);
    else if (now - w.touched > 30 * DAY) problems.push(`${w.file} was not touched for ${Math.round((now - w.touched) / DAY)} days. Is it still wanted?`);
    // A branch that was just created is an ancestor too. It counts as merged only when main has moved past it.
    if (w.branch && main && w.branch !== main && !quick && git(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${w.branch}`]) !== null) {
      const tip = (ref) => (git(root, ["rev-parse", ref]) ?? "").trim();
      if (tip(w.branch) !== tip(main) && isMerged(root, w.branch, main)) problems.push(`${w.file} is open, but its branch ${w.branch} is merged into ${main}.`);
    }
  }
  if (!quick && place) {
    for (const c of collisions(root, place, dirty)) problems.push(`Also changed in the worktree ${c.tree}: ${c.files.slice(0, 3).join(", ")}${c.files.length > 3 ? ` and ${c.files.length - 3} more` : ""}.`);
  }
  return {
    workDir,
    // The work of this branch first, and what still waits for a yes last.
    work: work.filter(isOpen).sort((a, b) => rank(a, branch) - rank(b, branch)).map((w) => ({ ...w, claims: claims.filter((c) => c.work === w.file).map((c) => ({ ...c, mine: isMine(c, place, me) })) })),
    handoff: readHandoff(root),
    branch, main, dirty,
    head: place ? (git(root, ["log", "-1", "--format=%h %s"]) ?? "").trim() : "",
    unmerged: place && !quick ? branches(root, main, branch) : [],
    check: quick ? null : checkState(root, place, config),
    redZone: Array.isArray(config.redZone) ? config.redZone.filter((p) => typeof p === "string" && p.trim()) : [],
    problems,
  };
}

const CHECK = {
  pass: "passes for these files", fail: "FAILS for these files", unchecked: "not run since the last change",
  unknown: "no run seen yet", none: "no check command set in .claude/forge.json", disabled: "switched off",
};

/** One entry for each piece of open work. */
function workLines(s, now, limit) {
  const lines = [];
  for (const w of s.work.slice(0, limit)) {
    const facts = [w.status === "draft" ? "draft, waits for a yes" : w.status || "no status", ...(w.checks ? [`${w.seen} of ${w.checks} checks seen`] : []), ...(w.branch ? [`branch ${w.branch}`] : [])];
    lines.push(`- ${w.file}: ${cap(w.title, 70)} (${facts.join(", ")})`);
    if (w.elsewhere) lines.push(`  This is how it stands on ${w.elsewhere.branch}${w.elsewhere.tree ? `, in ${w.elsewhere.tree}` : ""}. Read and change it there: what this folder has is older.`);
    if (w.next) lines.push(`  Next: ${cap(w.next, 200)}`);
    const others = w.claims.filter((x, i, all) => !x.mine && all.findIndex((y) => !y.mine && y.tool === x.tool && y.branch === x.branch) === i);
    for (const c of others.slice(0, 2)) lines.push(`  In use by ${c.tool || "somebody"} on ${c.branch || "no branch"}, ${ago(now - c.time)}. Ask before you work on it too.`);
  }
  if (s.work.length > limit) lines.push(`- and ${s.work.length - limit} more in ${s.workDir}/`);
  if (s.handoff) {
    lines.push(`- .claude/HANDOFF.md: ${cap(s.handoff.slice || "handoff", 70)} (${cap(s.handoff.state, 40)})`);
    if (s.handoff.next) lines.push(`  Next: ${cap(s.handoff.next, 200)}`);
  }
  return lines;
}

export function render(s, { now = Date.now(), max = MAX_BYTES } = {}) {
  const open = workLines(s, now, 4);
  const lines = open.length ? ["Open work:", ...open] : [`No open work in ${s.workDir}/.`];
  // Named here in full, because agents otherwise read the source of the gate to find out.
  if (s.redZone.length) lines.push(`Only with a person's yes: changes to ${s.redZone.slice(0, 6).map((p) => cap(p, 60)).join(", ")}${s.redZone.length > 6 ? ` and ${s.redZone.length - 6} more in .claude/forge.json` : " (the whole list)"}, and weaker tests`);
  if (s.branch) {
    lines.push(`Git: ${s.branch}${s.head ? ` at ${cap(s.head, 70)}` : ", no commit yet"}, ${s.dirty.length ? `${s.dirty.length} uncommitted: ${s.dirty.slice(0, 4).join(", ")}${s.dirty.length > 4 ? ", ..." : ""}` : "nothing uncommitted"}`);
    if (s.unmerged.length) lines.push(`Not in ${s.main}: ${s.unmerged.slice(0, 4).map((b) => `${b.name} (${b.commits} commit${b.commits === 1 ? "" : "s"}, ${ago(now - b.time)})`).join(", ")}${s.unmerged.length > 4 ? ` and ${s.unmerged.length - 4} more` : ""}`);
  } else lines.push("Git: this folder is not a repository");
  lines.push(`Check: ${CHECK[s.check] ?? s.check}`);
  if (s.problems.length) lines.push("Look at:", ...s.problems.slice(0, 5).map((p) => `- ${cap(p, 220)}`), ...(s.problems.length > 5 ? [`- and ${s.problems.length - 5} more: --json shows all`] : []));
  return shorten(lines, max);
}

function shorten(lines, max) {
  const size = (l) => Buffer.byteLength(l.join("\n"));
  if (size(lines) <= max) return lines.join("\n");
  const rest = "... cut. All of it: node .claude/hooks/forge-status.mjs --json";
  const kept = [...lines];
  while (kept.length > 1 && size([...kept, rest]) > max) kept.pop();
  return [...kept, rest].join("\n");
}

/** For the start of a session: the open work files only. Empty when there are none, so that a quiet project costs nothing. */
export function openWork(root, { max, now = Date.now() } = {}) {
  const s = readStatus(root, { quick: true, now });
  const known = s.work.filter((w) => w.status);
  if (!known.length) return "";
  return shorten(["Open work in this project. If the request belongs to one of these, read its file first:", ...workLines({ ...s, work: known, handoff: null }, now, 3)], max);
}

function home() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  if (!process.env.CLAUDE_PROJECT_DIR && path.basename(here) === "hooks" && path.basename(path.dirname(here)) === ".claude") return path.resolve(here, "../..");
  return projectRoot(process.cwd());
}

/** The path of a work file below the project, also when it was typed from another folder or without its folder. */
function workFile(root, typed) {
  const { work } = places(readConfig(root));
  const found = [path.resolve(typed), path.resolve(root, typed), path.join(root, work, typed), path.join(root, work, `${typed}.md`)].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
  const rel = found && path.relative(real(root), real(found)).split(path.sep).join("/");
  if (!rel || rel.startsWith("../")) throw new Error(`there is no work file "${typed}" in ${work}/`);
  return rel;
}

function main() {
  const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { dir: { type: "string" }, json: { type: "boolean" }, claim: { type: "string" }, release: { type: "boolean" } } });
  const root = real(v.dir ? path.resolve(v.dir) : home());
  const place = locate(root);
  if (v.claim !== undefined) {
    const file = workFile(root, v.claim);
    if (!place) throw new Error("claims need a git repository");
    const others = readClaims(root, place).filter((c) => c.work === file && !isMine(c, place));
    claim(root, place, file);
    process.stdout.write(`Claimed ${file}. Other tools on this computer see it for 4 hours after the last commit.\n`);
    for (const c of others) process.stdout.write(`Careful: ${c.tool || "somebody"} works on it too, on ${c.branch || "no branch"} in ${c.top}, ${ago(Date.now() - c.time)}.\n`);
    return;
  }
  if (v.release) {
    const n = place ? release(root, place, positionals[0] ? workFile(root, positionals[0]) : null) : 0;
    process.stdout.write(`Ended ${n} claim${n === 1 ? "" : "s"}.\n`);
    return;
  }
  const s = readStatus(root);
  process.stdout.write(`${v.json ? JSON.stringify(s, null, 2) : render(s)}\n`);
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  try { main(); } catch (e) { process.stderr.write(`bieber-forge: ${e.message}\n`); process.exitCode = 1; }
}
