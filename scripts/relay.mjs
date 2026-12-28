// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Relay: proves a change in three columns. What the request SAID the result must be, what it WAS with the version from
// before the change, and what it IS now. A change never starts in an empty world: it takes over from the version that
// runs today, with the records, clients and habits that one leaves behind.
//
//   node relay.mjs <scene.mjs|scene.py|...> [--base <commit>]      or      node relay.mjs [--base <commit>] -- <command>
//
// The scene prints one JSON line for each case: {"case": "2.5 kg", "said": 1000, "got": total}. It runs in the project
// folder of each version (the current folder of the process), so it loads the code from there. Other lines it prints are
// compared as text. RELAY is "old" or "new". RELAY_STATE is a folder that both share: what the old run saves there, the
// new run finds. Nothing is written into the project. The old version comes from git: the last commit, or the one before
// it when everything is committed.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { documentsOf, PYTHON, reachedByNode, reachedByPython, unproven, unreached, usersOf } from "./blind-spots.mjs";

const windows = process.platform === "win32";
const git = (dir, args, env) => {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28, windowsHide: true, env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`git ${args[0]}: ${(r.stderr || String(r.error ?? "")).trim()}`);
  return r.stdout.trim();
};
const attempt = (f) => { try { return f(); } catch { return null; } };

/** The commit to compare with: `wanted`, or HEAD while there is uncommitted work, or the commit before HEAD. */
export function baseOf(top, wanted) {
  if (wanted) return git(top, ["rev-parse", "--verify", `${wanted}^{commit}`]);
  if (git(top, ["status", "--porcelain"])) return git(top, ["rev-parse", "HEAD"]);
  return attempt(() => git(top, ["rev-parse", "HEAD~1"])) ?? git(top, ["rev-parse", "HEAD"]);
}

/** Writes the files of a commit into `target`, without a worktree or any trace in the repository. */
export function exportCommit(top, commit, target) {
  fs.mkdirSync(target, { recursive: true });
  const env = { GIT_INDEX_FILE: path.join(path.dirname(target), "index") };
  git(top, ["read-tree", commit], env);
  git(top, ["checkout-index", "-a", `--prefix=${target.split(path.sep).join("/")}/`], env);
}

/** Installed packages are not in git. The old version borrows them. */
function borrow(from, to) {
  for (const name of ["node_modules", ".venv", "venv", "vendor"]) {
    const source = path.join(from, name), link = path.join(to, name);
    if (fs.existsSync(source) && !fs.existsSync(link) && fs.existsSync(to)) attempt(() => fs.symlinkSync(source, link, windows ? "junction" : "dir"));
  }
}

const RUNNERS = { ".mjs": ["node"], ".js": ["node"], ".cjs": ["node"], ".ts": ["node"], ".mts": ["node"], ".py": windows ? ["python"] : ["python3"], ".rb": ["ruby"], ".php": ["php"], ".sh": ["sh"] };

/** Lines of both runs in one list: " " in both, "-" only old, "+" only new. */
export function compare(a, b) {
  if (a.length * b.length > 4e6) return [...a.map((l) => `- ${l}`), ...b.map((l) => `+ ${l}`)];
  const best = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i][j] = a[i] === b[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push(`  ${a[i++]}`); j++; }
    else if (i < a.length && (j === b.length || best[i + 1][j] >= best[i][j + 1])) out.push(`- ${a[i++]}`);
    else out.push(`+ ${b[j++]}`);
  }
  return out;
}

const canonical = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));

/** Splits what a scene printed into cases and other lines. The same name twice gets a number. */
export function readScene(lines) {
  const cases = new Map(), text = [], quotes = [];
  let request = "";
  for (const line of lines) {
    let c = null;
    if (line.trim()[0] === "{") c = attempt(() => JSON.parse(line));
    if (c && typeof c === "object" && typeof c.request === "string") { request = c.request; continue; }
    if (!c || typeof c !== "object" || !("case" in c)) { text.push(line); continue; }
    if (c.from) quotes.push(String(c.from));
    let name = String(c.case);
    for (let n = 2; cases.has(name); n++) name = `${c.case} (${n})`;
    cases.set(name, { said: "said" in c && c.said !== null ? canonical(c.said) : null, got: "got" in c ? canonical(c.got) ?? "undefined" : "nothing" });
  }
  return { cases, text, quotes, request };
}

/** Sorts the cases by what the three columns say about each other. */
export function judge(before, now) {
  const groups = { wrong: [], unasked: [], damage: [], open: [], fine: [] };
  for (const [name, { said, got: is }] of now) {
    const was = before.get(name)?.got ?? null;
    const row = { name, said, was, is };
    if (said === null) (was !== null && was !== is ? groups.unasked : groups.open).push(row);
    else {
      (is === said ? groups.fine : groups.wrong).push(row);
      if (is === said && was !== null && was !== said) groups.damage.push(row);
    }
  }
  for (const [name, { got }] of before) if (!now.has(name)) groups.unasked.push({ name, said: null, was: got, is: "(no result any more)" });
  return groups;
}

export function relay({ cwd, command, base }) {
  const top = git(cwd, ["rev-parse", "--show-toplevel"]);
  const inside = path.relative(fs.realpathSync.native(top), fs.realpathSync.native(cwd));
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "relay-")));
  try {
    const commit = baseOf(top, base), old = path.join(temp, "old"), state = path.join(temp, "state");
    exportCommit(top, commit, old);
    fs.mkdirSync(state);
    borrow(top, old);
    if (inside) borrow(cwd, path.join(old, inside));
    const spots = path.join(temp, "reached"), python = /^python/.test(path.basename(command[0])) && command[1]?.endsWith(".py");
    if (python) fs.writeFileSync(path.join(temp, "look.py"), PYTHON);
    const leg = (name, dir) => {
      if (!fs.existsSync(dir)) return { lines: ["(this folder did not exist)"], code: null };
      const watched = name === "new" && python ? [path.join(temp, "look.py"), command[1], `${spots}.json`, ...command.slice(2)] : command.slice(1);
      const r = spawnSync(command[0], watched, { cwd: dir, encoding: "utf8", timeout: 120000, maxBuffer: 1 << 26, windowsHide: true, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", RELAY: name, RELAY_STATE: state, ...(name === "new" ? { NODE_V8_COVERAGE: spots } : {}) } });
      const text = `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `\n${r.error.message}` : ""}`.replaceAll(dir, "<project>").replaceAll(dir.split(path.sep).join("/"), "<project>");
      return { lines: text.split(/\r?\n/).filter((l) => l.trim()), code: r.status };
    };
    const before = leg("old", path.join(old, inside)), now = leg("new", cwd);
    const was = readScene(before.lines), is = readScene(now.lines);
    const real = fs.realpathSync.native(cwd);
    const list = (args) => git(cwd, args).split("\0").filter(Boolean);
    const files = list(["ls-files", "-co", "--exclude-standard", "-z"]);
    const changed = [...new Set([...list(["diff", "--name-only", "--relative", "-z", commit, "--", "."]), ...list(["ls-files", "-o", "--exclude-standard", "-z"])])].filter((f) => fs.existsSync(path.join(cwd, f)));
    const code = changed.filter((f) => /\.([cm]?[jt]sx?|py)$/.test(f));
    const reached = python ? reachedByPython(`${spots}.json`) : reachedByNode(spots, real);
    const change = `${git(cwd, ["diff", "-U0", commit, "--", "."])}\n${changed.filter((f) => code.includes(f)).map((f) => fs.readFileSync(path.join(cwd, f), "utf8").slice(0, 20000)).join("\n")}`;
    return { commit: commit.slice(0, 7), before, now, groups: judge(was.cases, is.cases), cases: is.cases.size, lines: compare(was.text, is.text), request: is.request,
      words: unproven({ request: is.request, documents: documentsOf(cwd, files), quotes: is.quotes, change }),
      code: reached.size ? unreached({ reached, changed: code, users: usersOf(cwd, files, code) }) : [] };
  } finally { attempt(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })); }
}

const GUIDE = `Relay proves a change in three columns: what was SAID, what it WAS, what it IS.

1. Write a scene: a small script outside the project that loads the code from the current folder. It prints the words of the user once, and one JSON line for each case.

   JavaScript, scene.mjs                                              Python, scene.py
   const { total } = await import(process.cwd() + "/src/cart.js");    import json, os, sys; sys.path.insert(0, os.getcwd())
   const say = (x) => console.log(JSON.stringify(x));                 from shop.cart import total
   say({ request: "..." });                                           def say(**x): print(json.dumps(x))
   say({ case: "two of 333, 10% off", from: "round once",             say(request="...")
         said: 599, got: total(...) });                               say(**{"case": "two of 333, 10% off", "from": "round once", "said": 599, "got": total(...)})

   "from" quotes the words of the request or of a document that the case proves. "said" is what those words and good sense demand: work it out by hand before you run anything, never from the code. A refusal is a result too: catch the error and say "refused". Leave "said" out if you truly cannot tell. Look at effects as well as at return values: what was stored, taken away, sent.
   If a name exists only in one version, load whichever is there. What the old version saves in the folder of the variable RELAY_STATE, yours finds there.

2. Choose cases that can really happen here, about 8 to 20:
   - each verb, each exception and each number in the request and the documents
   - the exact limit, one step beyond it, nothing, an impossible value
   - the same call twice, two at once, the same thing written differently (case, spaces), the same events in another order
   - an outside system that refuses, fails or never answers, and a stop in the middle of the work
   - results that must stay as they are, also odd ones
   - what the old version leaves behind: records it wrote, also wrong, double or half finished ones, money already paid, work that began before the change, saved settings and tokens, files and programs that still speak the old way

3. Run it in the project folder:   node RELAY_FILE scene.mjs   (--base <commit> if the old version is not the last commit)
   It runs both versions and names what is wrong or not done, what changed although nobody said so, what was wrong until now, which words have no case, and which code no case has run. Settle each of them and run it again.`;

function run() {
  const args = process.argv.slice(2);
  let base, command;
  const b = args.indexOf("--base"), d = args.indexOf("--");
  if (b >= 0 && (d < 0 || b < d)) [, base] = args.splice(b, 2);
  const split = args.indexOf("--");
  if (split >= 0) command = args.slice(split + 1);
  else if (args[0]) {
    const file = path.resolve(args[0]), runner = RUNNERS[path.extname(file)];
    if (!fs.existsSync(file)) throw new Error(`no file ${file}`);
    if (!runner) throw new Error("this kind of file needs a command: node relay.mjs -- <command>");
    command = [...runner, file, ...args.slice(1)];
  }
  if (!command?.length) return console.log(GUIDE.replaceAll("RELAY_FILE", fileURLToPath(import.meta.url)));
  const r = relay({ cwd: process.cwd(), command, base });
  const cut = (v) => (v === null ? "-" : v.length > 300 ? `${v.slice(0, 300)}...` : v);
  const show = (title, rows, f) => { if (rows.length) console.log(`${title}\n${rows.slice(0, 40).map((x) => `  ${x.name}: ${f(x)}`).join("\n")}\n`); };
  const g = r.groups;
  const failed = r.before.code && r.now.code && r.before.lines.join("\n") === r.now.lines.join("\n");
  console.log(`Old version: commit ${r.commit}. ${r.cases} cases.\n`);
  if (failed) return console.log(`${r.now.lines.join("\n").slice(0, 3000)}\n\nThe scene fails in the same way with both versions: correct the scene first.`);
  show("WRONG OR NOT DONE. Your version does not give what was said:", g.wrong, (x) => `said ${cut(x.said)}, was ${cut(x.was)}, is ${cut(x.is)}`);
  show("CHANGED, AND NOBODY SAID SO. Undo it, or tell the user:", g.unasked, (x) => `was ${cut(x.was)}, is ${cut(x.is)}`);
  show("WRONG BEFORE, RIGHT NOW. What the old version did until today is still out there. Which records, files, payments, messages or clients hold the old result? Tell the user, and how to find them:", g.damage, (x) => `was ${cut(x.was)}, is ${cut(x.is)}`);
  show("NOTHING SAID. Decide what is right and write it down:", g.open, (x) => `is ${cut(x.is)}`);
  if (r.cases && !r.request) console.log('NO REQUEST. Let the scene print the words of the user once: {"request": "..."}. Relay then shows which of them have no case.\n');
  if (r.cases && r.words.length) console.log(`WORDS WITHOUT A CASE. No case quotes these. Add one for each that your change can touch, and look closely at every verb and every exception:\n${r.words.map((w) => `  ${w.from}: "${w.text.length > 260 ? `${w.text.slice(0, 260)}...` : w.text}"`).join("\n")}\n`);
  if (r.cases && r.code.length) console.log(`CODE NO CASE HAS RUN, in the files you changed and in those that use them. Does the same mistake live there, or does your change reach it?\n${r.code.map((c) => `  ${c.file}: ${c.functions ? c.functions.join(", ") : "not loaded at all"}`).join("\n")}\n`);
  if (g.fine.length) console.log(`AS SAID: ${g.fine.length} of ${r.cases}\n`);
  const text = r.lines.join("\n");
  if (text && (!r.cases || r.lines.some((l) => l[0] !== " "))) console.log(`Other output, "-" only the old version, "+" only yours:\n${text.length > 8000 ? `${text.slice(0, 8000)}\n...` : text}\n`);
  if (r.before.code || r.now.code) console.log(`Exit codes: old ${r.before.code}, new ${r.now.code}.\n`);
  if (!r.cases && !r.lines.some((l) => l[0] !== " ")) console.log("No difference. If the change should be visible, the scene does not reach it.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { run(); } catch (e) { console.error(`relay: ${e.message}`); process.exitCode = 1; }
}
