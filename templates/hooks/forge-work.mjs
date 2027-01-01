// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// What is open, and who is working on it. Shared by forge-status.mjs and forge-gate.mjs.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { git } from "./forge-common.mjs";

/** Work that nobody touched for this long is no longer claimed. */
export const CLAIM_HOURS = 4;

const posix = (p) => p.split(path.sep).join("/");
const folder = (value, fallback) => (typeof value === "string" && value.trim() ? value.trim().replace(/\\/g, "/").replace(/^\.\/+|\/+$/g, "") : fallback);

/** Where a project keeps unfinished and finished work. A project with an order of its own says so in forge.json -> docs. */
export function places(config = {}) {
  const base = config.mode === "personal" ? ".claude" : "docs";
  return { work: folder(config.docs?.work, `${base}/work`), archive: folder(config.docs?.archive, `${base}/archive`) };
}

const DONE = /\b(done|completed?|finished|implemented|released|shipped|merged)\b/i;
const NOT_DONE = /\b(not|never|partly|partially|until|before|half)\b|\d\s*%/i;
const WORDS = [
  ["dropped", /^(dropped|cancell?ed|superseded|replaced|rejected|abandoned|obsolete|deprecated)\b/i],
  ["blocked", /^(blocked|on hold|paused|waiting)\b/i],
  ["draft", /^(draft|proposed|proposal|idea|review)\b/i],
  ["open", /^(approved|accepted|confirmed|active|open|ongoing|in[ _-]progress|wip|started|todo|planned|ready)\b/i],
];

/** One of done, dropped, blocked, draft, open. Empty when the document does not say. */
export function statusOf(text) {
  const head = text.split(/\r?\n/).slice(0, 40).join("\n");
  const raw = head.match(/^[>\s*_|-]*status[*_]*\s*[:|]\s*[*_`]*\s*([^\n|]+)/mi)?.[1]?.replace(/[*_`]+\s*$/, "").trim() ?? "";
  const said = WORDS.find(([, re]) => re.test(raw))?.[0] ?? "";
  if (said !== "dropped" && DONE.test(raw) && !NOT_DONE.test(raw)) return { raw, status: "done" };
  return { raw, status: said };
}

const clean = (text) => text.replace(/^\uFEFF/, "").replace(/<!--[\s\S]*?-->/g, "");
export const boxes = (text) => ({ open: (text.match(/^\s*(?:[-*+]|\d+\.)\s+\[ \]/gm) ?? []).length, ticked: (text.match(/^\s*(?:[-*+]|\d+\.)\s+\[x\]/gmi) ?? []).length });

function section(text, heading) {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((l) => new RegExp(`^##\\s+${heading}\\b`, "i").test(l));
  if (at === -1) return null;
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((l) => /^##?\s/.test(l));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
}

const field = (text, name) => text.match(new RegExp(`^${name}:[ \\t]*(.+)$`, "mi"))?.[1]?.trim() ?? "";

/** A line such as "Paths: src/auth/**, `tests/login.test.ts`". A folder stands for everything in it. */
export function parsePaths(value) {
  return (value ?? "").split(",").map((p) => p.trim().replace(/^`|`$/g, "").replace(/\\/g, "/").replace(/^\.\//, "")).filter(Boolean)
    .map((p) => (p.endsWith("/") ? `${p}**` : p));
}

export function parseWork(file, source) {
  const text = clean(source);
  const { raw, status } = statusOf(text);
  const now = section(text, "Now");
  const checks = boxes(section(text, "Acceptance checks") ?? text);
  return {
    file,
    title: text.match(/^#\s+(.+)$/m)?.[1].trim() ?? path.posix.basename(file, ".md"),
    status, statusText: raw,
    branch: field(text, "Branch").replace(/`/g, ""),
    paths: parsePaths(field(text, "Paths")),
    asked: Boolean(section(text, "Asked")),
    reqs: [...new Set(text.match(/\bREQ-\d+\b/g) ?? [])],
    approved: raw.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ?? "",
    follows: [...text.matchAll(/\bchange of (\d{4}-\d{2}-\d{2})\b/gi)].map((m) => m[1]),
    next: (now ?? "").split(/\r?\n/).map((l) => l.trim().replace(/^[-*]\s+/, "")).filter((l) => l && !/^\[?FILL:/i.test(l)).join(" "),
    seen: checks.ticked, checks: checks.ticked + checks.open,
  };
}

/** Every work file of the project, the one changed last first. */
export function readWork(root, config) {
  const { work } = places(config);
  let names;
  try { names = fs.readdirSync(path.join(root, work)); } catch { return []; }
  const list = [];
  for (const name of names.filter((n) => /\.md$/i.test(n) && !/^readme\.md$/i.test(n))) {
    const full = path.join(root, work, name);
    try { list.push({ ...parseWork(`${work}/${name}`, fs.readFileSync(full, "utf8")), touched: fs.statSync(full).mtimeMs }); } catch { /* gone again */ }
  }
  return list.sort((a, b) => b.touched - a.touched || a.file.localeCompare(b.file));
}

/**
 * Work files that went on in another branch. A tool that opens the project in its main folder would otherwise read
 * the plan as it was before the work began, or not see it at all. The copy here wins when it changed last.
 */
export function workElsewhere(root, config, dirty = []) {
  const { work } = places(config);
  const head = (git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]) ?? "").trim();
  if (!head) return [];
  const branches = (git(root, ["for-each-ref", "--sort=-committerdate", "--count=12", "--no-merged", "HEAD", "--format=%(refname:short)%09%(worktreepath)", "refs/heads"]) ?? "").split("\n").filter(Boolean).map((l) => l.split("\t"));
  const prefix = (git(root, ["rev-parse", "--show-prefix"]) ?? "").trim();
  const found = new Map();
  for (const [branch, tree] of branches) {
    const rows = (git(root, ["diff", "--name-status", "--no-renames", "-z", `HEAD...${branch}`, "--", work]) ?? "").split("\0");
    for (let i = 0; i + 1 < rows.length; i += 2) {
      const full = rows[i + 1];
      const file = full.startsWith(prefix) ? full.slice(prefix.length) : full;
      if (path.posix.dirname(file) !== work || !/\.md$/i.test(file) || /(^|\/)readme\.md$/i.test(file) || dirty.includes(file)) continue;
      const time = (ref) => Number((git(root, ["log", "-1", "--format=%ct", ref, "--", file]) ?? "").trim() || 0) * 1000;
      const there = time(branch);
      if (there <= time("HEAD") || there <= (found.get(file)?.touched ?? 0)) continue;
      const source = rows[i] === "D" ? null : git(root, ["show", `${branch}:${full}`]);
      found.set(file, { ...(source === null ? { file, gone: true } : parseWork(file, source)), touched: there, elsewhere: { branch, tree: tree || "" } });
    }
  }
  return [...found.values()];
}

/**
 * Wishes that changed: the table under "## Changed" in the project brief. A row names a date and the requirements.
 * The text of the brief says only what holds now, and this table says what it was before.
 */
export function readChanges(root) {
  for (const file of ["docs/project-brief.md", ".claude/project-brief.md"]) {
    let text;
    try { text = clean(fs.readFileSync(path.join(root, file), "utf8")); } catch { continue; }
    return (section(text, "Changed") ?? "").split(/\r?\n/).map((row) => ({ file, date: row.match(/^\|\s*(\d{4}-\d{2}-\d{2})\s*\|/)?.[1], reqs: [...new Set(row.match(/\bREQ-\d+\b/g) ?? [])] })).filter((c) => c.date && c.reqs.length);
  }
  return [];
}

/** Changes that this work was agreed before, and does not name as "change of <date>". */
export const missedChanges = (w, changes) => changes.filter((c) => c.reqs.some((r) => w.reqs.includes(r)) && !w.follows.includes(c.date) && !(w.approved > c.date));

export const isOpen = (w) => w.status !== "done" && w.status !== "dropped";

/** Which AI tool runs this command. Empty for a person in a terminal, and for a tool that leaves no trace. */
export function who(env = process.env) {
  const has = (re) => Object.keys(env).some((k) => re.test(k) && env[k]);
  const tool = env.FORGE_TOOL
    || (env.CLAUDECODE ? "claude" : has(/^CODEX_(?!HOME$)/) ? "codex" : env.GEMINI_CLI ? "gemini" : has(/^ANTIGRAVITY_(?!HOME$)/) ? "antigravity" : env.CURSOR_AGENT ? "cursor" : "");
  const session = env.FORGE_SESSION || (tool === "claude" ? env.CLAUDE_CODE_SESSION_ID : tool === "codex" ? env.CODEX_THREAD_ID : "") || "";
  return { tool, session };
}

const claimDir = (place) => path.join(place.common, "forge", "claims");
const project = (root, place) => posix(path.relative(place.top, root));

/** Claims of every tool and worktree on this computer that are still fresh. */
export function readClaims(root, place, now = Date.now()) {
  if (!place) return [];
  let names;
  try { names = fs.readdirSync(claimDir(place)); } catch { return []; }
  const list = [];
  for (const name of names.filter((n) => n.endsWith(".json"))) {
    const full = path.join(claimDir(place), name);
    try {
      const c = JSON.parse(fs.readFileSync(full, "utf8"));
      if (!(now - c.time < CLAIM_HOURS * 3600e3) || !fs.existsSync(c.top)) fs.rmSync(full, { force: true });
      else if (c.project === project(root, place)) list.push(c);
    } catch { /* half written, or gone again */ }
  }
  return list.sort((a, b) => b.time - a.time);
}

const claimFile = (c) => `${crypto.createHash("sha1").update([c.project, c.work, c.tool, c.session, c.top].join("\0")).digest("hex").slice(0, 16)}.json`;

/** Says that this session works on a work file. The same session renews its claim. Lives in .git, so it is never committed. */
export function claim(root, place, work, { me = who(), now = Date.now() } = {}) {
  if (!place) return null;
  const c = { work, ...me, project: project(root, place), top: place.top, branch: (git(root, ["branch", "--show-current"]) ?? "").trim(), time: now };
  const target = path.join(claimDir(place), claimFile(c));
  fs.mkdirSync(claimDir(place), { recursive: true });
  fs.writeFileSync(`${target}.${process.pid}`, JSON.stringify(c));
  fs.renameSync(`${target}.${process.pid}`, target);
  return c;
}

/** Ends the claims of this session, on one work file or on all. */
export function release(root, place, work, { me = who() } = {}) {
  let ended = 0;
  for (const c of readClaims(root, place)) {
    if (work && c.work !== work) continue;
    if (!isMine(c, place, me)) continue;
    fs.rmSync(path.join(claimDir(place), claimFile(c)), { force: true });
    ended++;
  }
  return ended;
}

/**
 * A person in the same folder is not warned about the agent whose work they look at. Two tools, or two sessions
 * of one tool, are strangers, and so is everybody in another worktree.
 */
export function isMine(c, place, me = who()) {
  if (c.top !== place.top) return false;
  if (!me.tool || !c.tool) return true;
  return c.tool === me.tool && (!c.session || !me.session || c.session === me.session);
}

/** The branch everything is merged into, or null. */
export function mainBranch(root, config = {}) {
  const known = (b) => b && git(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${b}`]) !== null;
  const remote = (git(root, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]) ?? "").trim();
  return [config.mainBranch, remote.replace(/^origin\//, ""), "main", "master", "trunk", "develop"].find(known) ?? (remote || null);
}

/** True when merging the branch would change nothing, which is also the case after a squash merge. */
export function isMerged(root, branch, main) {
  if (git(root, ["merge-base", "--is-ancestor", branch, main]) !== null) return true;
  const merged = git(root, ["merge-tree", "--write-tree", main, branch]);
  return merged !== null && merged.trim() === (git(root, ["rev-parse", `${main}^{tree}`]) ?? "").trim();
}

export const ago = (ms) => {
  const min = Math.max(0, Math.round(ms / 60000));
  return min < 1 ? "just now" : min < 60 ? `${min} min ago` : min < 48 * 60 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} days ago`;
};
