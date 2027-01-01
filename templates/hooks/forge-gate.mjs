// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// One gate for every tool and every person. Started by git and by CI.
//
//   node .claude/hooks/forge-gate.mjs --install           once in each clone: git hooks are not part of a clone
//   node .claude/hooks/forge-gate.mjs --approve "<why>"   a person says yes to what is staged now
//   node .claude/hooks/forge-gate.mjs --ci [--base <ref>] [--no-check]
//   node .claude/hooks/forge-gate.mjs --hook pre-commit|pre-push     what git runs
//
// It stops what is clearly wrong: secrets, weakened tests, a red zone without a yes, a failing check.
// It only warns about the rest: files outside the agreed work, files somebody else works on, a large change nobody wrote down.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { fingerprint, git, locate, matcher, readConfig, runCheck, stateStore, windows } from "./forge-common.mjs";
import { findSecretKind } from "./forge-guard.mjs";
import { checkTestIntegrity, parseUnifiedDiff } from "./forge-test-integrity.mjs";
import { ago, claim, isMine, isOpen, places, readClaims, readWork, who } from "./forge-work.mjs";

const LARGE = { files: 10, lines: 500 };
const HOOKS = ["pre-commit", "pre-push"];
const SELF = ".claude/hooks/forge-gate.mjs";
const STOP = 3; // node itself ends with 1 when a file is damaged, and that is no reason to stop a commit
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|vue|svelte|php|java|kt|rs|go|py|rb|cs|swift|dart|c|cc|cpp|h|gd|sql)$/i;
// These change along with any work and say nothing about its scope.
const SIDE_FILES = matcher(["*.md", "*.mdx", "*.lock", "*-lock.json", "*-lock.yaml", "go.sum", "docs/**", ".claude/**", ".agents/**", ".codex/**", ".gitignore"]);

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const list = (files, n = 5) => `${files.slice(0, n).join(", ")}${files.length > n ? ` and ${files.length - n} more` : ""}`;

// --- what is clearly wrong ---

const ENV_FILE = /(^|\/)\.env(\.(?!example|sample|template|dist|defaults?)[\w.-]+)?$/i;
const SECRET_NAME = /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|API_?KEY|ACCESS_?KEY)/i;
const PUBLIC_NAME = /^(VITE|NEXT_PUBLIC|NUXT_PUBLIC|REACT_APP|EXPO_PUBLIC|PUBLIC)_/i;
const NO_VALUE = /^(change[-_ ]?me|your[-_ ]|x{3,}|<|\$\{|example|dummy|placeholder|todo)/i;

/** A name that looks secret with a value that looks real, in an env file. Returns the name only. */
function envSecret(line) {
  const m = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*["']?([^"'#\s]+)/);
  return m && SECRET_NAME.test(m[1]) && !PUBLIC_NAME.test(m[1]) && m[2].length >= 8 && !NO_VALUE.test(m[2]) ? m[1] : null;
}

/** Secrets in added lines. Names the file, the line and the kind, never the value. */
export function findSecrets(records, config) {
  if (config.guard === false || config.guard?.secrets === false) return [];
  const allowed = matcher(Array.isArray(config.guard?.allowPaths) ? config.guard.allowPaths.filter((p) => typeof p === "string") : []);
  const found = new Map();
  for (const r of records) {
    if (r.isDeleted || allowed(r.file)) continue;
    for (const { line, text } of r.added) {
      const kind = findSecretKind(text);
      const name = !kind && ENV_FILE.test(r.file) ? envSecret(text) : null;
      if ((kind || name) && !found.has(r.file)) found.set(r.file, `${r.file}:${line} holds ${kind ? `${/^[AEIOU]/.test(kind) ? "an" : "a"} ${kind}` : `a value for ${name}`}`);
    }
  }
  return [...found.values()];
}

const diffOptions = ["--no-renames", "--relative", "--no-prefix", "--unified=0", "--no-color", "--no-ext-diff"];
const stagedRecords = (root) => parseUnifiedDiff(git(root, ["-c", "core.quotePath=false", "diff", "--cached", ...diffOptions, "--", "."]) ?? "");
/** Every added line of these commits, also one that a later commit took out again: it stays in the history. */
const commitRecords = (root, range) => {
  const out = git(root, ["-c", "core.quotePath=false", "log", "-p", "--format=", ...diffOptions, ...range, "--", "."]);
  return out === null ? null : out.split(/^(?=diff --git )/m).flatMap((part) => parseUnifiedDiff(part));
};

/** All staged files below root, with what happens to them. */
function stagedFiles(root) {
  const parts = (git(root, ["diff", "--cached", "--name-only", "--no-renames", "--relative", "-z", "--", "."]) ?? "").split("\0");
  return parts.filter(Boolean);
}

const stagedId = (root) => crypto.createHash("sha1").update(git(root, ["diff", "--cached", "--raw", "--no-abbrev", "--no-renames", "-z"]) ?? "").digest("hex");
const redZone = (config) => matcher(Array.isArray(config.redZone) ? config.redZone.filter((p) => typeof p === "string" && p.trim()) : []);

// --- what somebody should look at ---

const covers = (work, file) => work.paths.length > 0 && matcher(work.paths)(file);

/** The open work this commit belongs to: by branch, else by what this session claimed. */
function currentWork(open, branch, claims, place, me) {
  const byBranch = open.filter((w) => w.branch && w.branch === branch);
  if (byBranch.length) return byBranch;
  const mine = new Set(claims.filter((c) => isMine(c, place, me) && c.branch === branch).map((c) => c.work));
  return open.filter((w) => mine.has(w.file) && !w.branch);
}

function lookAt(root, place, config, files, records) {
  const notes = [];
  const me = who();
  const { work: workDir } = places(config);
  const open = readWork(root, config).filter(isOpen);
  const claims = readClaims(root, place);
  const branch = (git(root, ["branch", "--show-current"]) ?? "").trim();
  const current = currentWork(open, branch, claims, place, me);
  const code = files.filter((f) => !SIDE_FILES(f));

  const scoped = current.filter((w) => w.paths.length);
  if (scoped.length && scoped.length === current.length) {
    const outside = code.filter((f) => !scoped.some((w) => covers(w, f)));
    if (outside.length) notes.push(`Outside the agreed work (${scoped.map((w) => `${w.file}, "${w.title}"`).join("; ")}): ${list(outside)}. If they belong to it, add them to its "Paths:" line. If nobody asked for them, leave them out.`);
  }
  for (const w of open) {
    const other = claims.find((c) => c.work === w.file && !isMine(c, place, me));
    const same = other && code.filter((f) => covers(w, f));
    if (same?.length) notes.push(`${other.tool || "Somebody"} works on ${w.file} on ${other.branch || "no branch"} (${ago(Date.now() - other.time)}) and may change the same files: ${list(same)}. Ask before you go on.`);
  }
  const source = code.filter((f) => CODE.test(f));
  const lines = records.filter((r) => source.includes(r.file)).reduce((n, r) => n + r.added.length, 0);
  const written = current.length || files.some((f) => f.startsWith(`${workDir}/`)) || open.some((w) => source.some((f) => covers(w, f)));
  if (!written && (source.length > LARGE.files || lines > LARGE.lines)) {
    notes.push(`A large change (${source.length} code files, ${lines} new lines) that no file in ${workDir}/ asks for. Write down who asked for what, the checks and what is not wanted, so that the next person or tool knows.`);
  }
  // Work that is being committed is claimed, so that the other tools see it without anybody having to say so.
  for (const w of current) claim(root, place, w.file, { me });
  return notes;
}

// --- the moments ---

const result = () => ({ stops: [], notes: [] });

async function preCommit(root, place, config) {
  const r = result();
  if (config.error) r.notes.push(`${config.error}. Only the built-in rules were used.`);
  const files = stagedFiles(root);
  if (!files.length) return r;
  const records = stagedRecords(root);
  for (const s of findSecrets(records, config)) r.stops.push({ rule: "secret", text: `${s}. Take it out and read it from the environment. If it was ever pushed or shared, it has to be replaced. If it is made up for a test, write forge-guard-ignore on that line.` });
  const first = git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]) === null;
  const merging = git(root, ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]) !== null;
  if (first || merging) return r; // nothing to compare with, or the work of others that was checked already
  const asks = [];
  const tests = await checkTestIntegrity(root, { staged: true });
  if (tests.status === "error") r.notes.push(`The tests were not compared: ${tests.error}.`);
  for (const v of tests.violations) asks.push({ rule: "weaker-tests", text: `${v.message}. Repair the code instead of the test.` });
  const fresh = new Set((git(root, ["diff", "--cached", "--name-only", "--no-renames", "--relative", "--diff-filter=A", "-z", "--", "."]) ?? "").split("\0"));
  const zone = files.filter(redZone(config));
  const red = zone.filter((f) => !fresh.has(f));
  const begun = zone.filter((f) => fresh.has(f)); // a new project would be stopped at each step, and nothing that works can break
  if (begun.length) r.notes.push(`New in the red zone: ${list(begun)}. From now on each change to ${begun.length === 1 ? "it" : "them"} needs the yes of a person.`);
  if (red.length) asks.push({ rule: "red-zone", text: `${list(red)} ${red.length === 1 ? "is" : "are"} in the red zone of this project, where each change needs the yes of a person.` });
  if (asks.length && !approvals(root, place).some((a) => a.id === stagedId(root))) {
    r.stops.push(...asks);
    r.ask = true;
  }
  r.notes.push(...lookAt(root, place, config, files, records));
  return r;
}

const gateStore = (root, place) => stateStore(root, place, ".gate.json");
const approvals = (root, place) => gateStore(root, place).read().approved ?? [];

/** Runs the project's check unless these exact files passed it already. */
async function projectCheck(root, place, config, r) {
  const check = config.check;
  if (config.error) { r.stops.push({ rule: "settings", text: `${config.error}, so nobody knows what the check is. Repair the file.` }); return; }
  if (check === false) return;
  if (!check?.command) { r.notes.push('This project has no check command, so nothing proved that it works. Set "check" in .claude/forge.json.'); return; }
  const store = stateStore(root, place);
  const before = fingerprint(root, place, check.ignore);
  if (!before.error && store.read().passed?.includes(before.id)) return;
  const command = (windows && check.windows) || check.command;
  process.stderr.write(`bieber-forge: running "${command}"\n`);
  const seconds = check.timeoutSeconds ?? 600;
  const run = await runCheck(root, command, seconds);
  if (run.code !== 0) {
    r.stops.push({ rule: "check", text: run.timedOut ? `"${command}" did not finish in ${seconds} seconds.` : `"${command}" fails. Repair the cause, not the check.${run.output}` });
    return;
  }
  if (!before.error) store.update((s) => { s.passed = [...(s.passed ?? []).filter((x) => x !== before.id), before.id].slice(-20); delete s.failing; });
}

async function prePush(root, place, config) {
  const r = result();
  const records = commitRecords(root, ["HEAD", "--not", "--remotes"]);
  if (records === null) r.notes.push("The commits could not be read, so they were not searched for secrets.");
  for (const s of findSecrets(records ?? [], config)) r.stops.push({ rule: "secret", text: `A commit that is not pushed yet: ${s}. Taking it out in a new commit is not enough, because it stays in the history. Ask the user how to rewrite these commits.` });
  await projectCheck(root, place, config, r);
  const loose = (git(root, ["status", "--porcelain", "--", "."]) ?? "").split("\n").filter(Boolean).length;
  if (loose && config.check?.command && !r.stops.length) r.notes.push(`${loose} uncommitted file(s) were there when the check passed. They are not part of this push.`);
  return r;
}

/** The commit to compare with in CI, or null when CI fetched too little. A push can hold many commits, and all of them count. */
function ciBase(root, given, env = process.env) {
  if (given) {
    const base = (git(root, ["merge-base", given, "HEAD"]) ?? "").trim();
    if (!base) throw new Error(`there is no commit "${given}" to compare with. Let CI fetch the whole history`);
    return base;
  }
  let event = {};
  try { event = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, "utf8")); } catch { /* not GitHub */ }
  const head = (git(root, ["rev-parse", "HEAD"]) ?? "").trim();
  const main = event.repository?.default_branch || env.CI_DEFAULT_BRANCH;
  for (const ref of [env.GITHUB_BASE_REF && `origin/${env.GITHUB_BASE_REF}`, env.CI_MERGE_REQUEST_DIFF_BASE_SHA, event.before, env.CI_COMMIT_BEFORE_SHA, main && `origin/${main}`, "HEAD~1"]) {
    const base = ref && !/^0+$/.test(ref) ? (git(root, ["merge-base", ref, "HEAD"]) ?? "").trim() : "";
    if (base && base !== head) return base;
  }
  return null;
}

async function ci(root, place, config, { base: given, check }) {
  const r = result();
  const base = ciBase(root, given);
  const range = base ? [`${base}..HEAD`] : ["HEAD"];
  for (const s of findSecrets(commitRecords(root, range) ?? [], config)) r.stops.push({ rule: "secret", text: `${s}. Replace it where it is used, because it is in the history now.` });
  if (!base) r.notes.push("There is no earlier commit to compare with, so tests were not compared. Let CI fetch the whole history, for example with fetch-depth: 0.");
  else {
    const said = (git(root, ["log", "--format=%B", `${base}..HEAD`]) ?? "").match(/^Gate-Approved:\s*(\S.*)$/mi)?.[1];
    const tests = await checkTestIntegrity(root, { base });
    if (tests.status === "error") r.stops.push({ rule: "settings", text: `The tests could not be compared: ${tests.error}.` });
    for (const v of tests.violations) {
      if (said) r.notes.push(`${v.message}. Approved in a commit: ${said}`);
      else r.stops.push({ rule: "weaker-tests", text: `${v.message}. If a person agreed to it, a commit has to say so in a line "Gate-Approved: <why>".` });
    }
    const red = (git(root, ["diff", "--name-only", "--no-renames", "--relative", "-z", base, "HEAD", "--", "."]) ?? "").split("\0").filter(Boolean).filter(redZone(config));
    if (red.length) r.notes.push(`In the red zone, look at these yourself: ${list(red, 20)}`);
  }
  if (check) await projectCheck(root, place, config, r);
  return r;
}

// --- installing ---

const marks = (prefix) => [`# bieber-forge gate (${prefix || "."}): begin`, `# bieber-forge gate (${prefix || "."}): end`];
const quote = (s) => `'${s.replace(/'/g, "'\\''")}'`;

function block(name, prefix, root) {
  const [begin, end] = marks(prefix);
  // A new worktree of a personal setup has no .claude folder, so the gate of the first folder serves it too.
  return [
    begin,
    `gate=${quote(`${prefix}${SELF}`)}`,
    `[ -f "$gate" ] || gate=${quote(`${root.split(path.sep).join("/")}/${SELF}`)}`,
    'if [ -f "$gate" ]; then',
    "  if command -v node >/dev/null 2>&1; then",
    `    node "$gate" --hook ${name} --dir ${quote(prefix || ".")} </dev/null`,
    "    case $? in",
    "      0) ;;",
    `      ${STOP}) exit 1 ;;`,
    '      *) echo "bieber-forge: the gate could not start, so nothing was checked here. Its files in .claude/hooks are damaged or from different versions: run /bieber-forge:doctor, or take them from git." >&2 ;;',
    "    esac",
    "  else",
    '    echo "bieber-forge: node is not on the PATH, so nothing was checked here. CI still checks." >&2',
    "  fi",
    "fi",
    end,
  ].join("\n");
}

const without = (text, prefix) => {
  const [begin, end] = marks(prefix);
  const from = text.indexOf(begin), to = text.indexOf(end);
  return from === -1 || to === -1 ? text : text.slice(0, from) + text.slice(to + end.length).replace(/^\r?\n/, "");
};

/** The folder git or a hook manager takes the hooks from, and whether its files belong to the repository. */
function hookFolder(root, place) {
  const raw = (git(place.top, ["rev-parse", "--git-path", "hooks"]) ?? "").trim();
  let dir = path.resolve(place.top, raw);
  if (path.basename(dir) === "_" && path.basename(path.dirname(dir)) === ".husky") dir = path.dirname(dir);
  const inside = (parent) => { const rel = path.relative(real(parent), path.join(real(path.dirname(dir)), path.basename(dir))); return !rel.startsWith("..") && !path.isAbsolute(rel); };
  return { dir, local: inside(place.common), repo: !inside(place.common) && inside(place.top) };
}

/** True when git starts this gate at a commit and at a push in this clone. */
export function gateInstalled(root, place) {
  if (!place) return false;
  const prefix = path.relative(place.top, root).split(path.sep).join("/");
  const { dir } = hookFolder(root, place);
  const [begin] = marks(prefix && `${prefix}/`);
  return HOOKS.every((h) => { try { return fs.readFileSync(path.join(dir, h), "utf8").includes(begin); } catch { return false; } });
}

/** Puts the gate beside hooks that are there already. Nothing of them is changed. */
export function installGate(root, { remove = false, dry = false, personal = false } = {}) {
  const place = locate(root);
  const files = [], warnings = [];
  if (!place) return { files, warnings: ["The gate needs a git repository."] };
  const rel = path.relative(place.top, real(root)).split(path.sep).join("/");
  const prefix = rel && `${rel}/`;
  const { dir, local, repo } = hookFolder(root, place);
  if (!local && !repo) return { files, warnings: [`git takes its hooks from ${dir}, which serves other projects too, so the gate was not installed there.`] };
  if (repo && personal && !remove) return { files, warnings: [`The hooks of this project lie in the repository (${path.relative(place.top, dir)}), and your setup is personal, so the gate was not installed. Run it yourself before a commit: node ${SELF} --hook pre-commit`] };
  for (const name of HOOKS) {
    const file = path.join(dir, name);
    let old = null;
    try { old = fs.readFileSync(file, "utf8"); } catch { /* there is none */ }
    const shown = path.relative(place.top, file).split(path.sep).join("/");
    const shebang = old?.match(/^#!.*\r?\n?/)?.[0] ?? "";
    if (shebang && !/\b(sh|bash|dash|zsh|ksh)\b/.test(shebang)) { warnings.push(`${shown} is not a shell script, so the gate was not added. Let it run: node ${prefix}${SELF} --hook ${name}`); continue; }
    const rest = without((old ?? "").slice(shebang.length), prefix);
    // Ours comes first: an old hook may end with "exit 0" or "exec", and nothing after that would run.
    const next = remove ? shebang + rest : `${shebang || (repo && old !== null ? "" : "#!/bin/sh\n")}${block(name, prefix, real(root))}\n${rest}`;
    const empty = remove && !next.replace(/^#!.*$/m, "").trim();
    files.push({ file: shown, change: old === null ? (remove ? "same" : "create") : next === old ? "same" : remove ? "remove" : "update" });
    if (/lefthook|generated by pre-commit|simple-git-hooks/i.test(rest) && !remove) warnings.push(`${shown} is written by a hook manager, which may write it again without the gate. Add this command to its settings: node ${prefix}${SELF} --hook ${name}`);
    if (dry || next === old || (remove && old === null)) continue;
    if (empty) { fs.rmSync(file); continue; }
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, next, { mode: 0o755 });
    try { fs.chmodSync(file, 0o755); } catch { /* Windows */ }
  }
  return { files, warnings };
}

// --- start ---

function report(r, moment) {
  const out = [];
  if (r.stops.length) out.push(`bieber-forge: the ${moment} was stopped.`, ...r.stops.map((s) => `- [${s.rule}] ${s.text}`));
  if (r.ask) out.push(`If this is really wanted, a person looks at the staged change and runs, in their own terminal: node ${SELF} --approve "<why>"`, "An AI agent does not run that. It asks the user and says what would change and why.");
  if (r.stops.length && moment !== "build") out.push("Then try again. Do not go around it with --no-verify. Where CI runs the gate, it finds the same.");
  if (r.notes.length) out.push("bieber-forge: please look at this:", ...r.notes.map((n) => `- ${n}`));
  if (out.length) process.stderr.write(`${out.join("\n")}\n`);
  return !r.stops.length ? 0 : moment === "build" ? 1 : STOP;
}

function approve(root, place, config, why) {
  if (!why.trim()) throw new Error("say why, for example --approve \"the old test described the old price\"");
  if (who().tool) throw new Error("this is for a person. Ask the user to look at the staged change and to run this command in their own terminal");
  const files = stagedFiles(root);
  if (!files.length) throw new Error("nothing is staged. Run git add first");
  gateStore(root, place).update((s) => { s.approved = [...(s.approved ?? []), { id: stagedId(root), why, time: Date.now() }].slice(-20); });
  process.stdout.write(`Approved for exactly what is staged now: ${list(files)}.\nIf tests are part of it, put this line into the commit message, so that CI knows it too:\nGate-Approved: ${why}\n`);
}

async function main() {
  // Git gives a hook paths that are relative to the folder it starts in, and this file also works in others.
  for (const k of ["GIT_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE", "GIT_COMMON_DIR"]) if (process.env[k]) process.env[k] = path.resolve(process.env[k]);
  const { values: v } = parseArgs({
    options: { dir: { type: "string" }, hook: { type: "string" }, install: { type: "boolean" }, uninstall: { type: "boolean" }, approve: { type: "string" }, ci: { type: "boolean" }, base: { type: "string" }, "no-check": { type: "boolean" } },
  });
  const here = path.dirname(fileURLToPath(import.meta.url));
  const installed = path.basename(here) === "hooks" && path.basename(path.dirname(here)) === ".claude";
  const root = real(v.dir ? path.resolve(v.dir) : installed ? path.resolve(here, "../..") : process.cwd());
  const place = locate(root);
  if (!place) throw new Error(`${root} is not in a git repository`);
  const config = readConfig(root);
  if (v.install || v.uninstall) {
    const r = installGate(root, { remove: Boolean(v.uninstall), personal: config.mode === "personal" });
    for (const f of r.files) process.stdout.write(`${f.change}: ${f.file}\n`);
    for (const w of r.warnings) process.stdout.write(`${w}\n`);
    return r.files.length ? 0 : 1;
  }
  if (v.approve !== undefined) { approve(root, place, config, v.approve); return 0; }
  if (v.ci) return report(await ci(root, place, config, { base: v.base, check: !v["no-check"] }), "build");
  if (config.gate === false) return 0;
  if (v.hook === "pre-commit") return report(await preCommit(root, place, config), "commit");
  if (v.hook === "pre-push") return report(await prePush(root, place, config), "push");
  throw new Error("use --hook pre-commit, --hook pre-push, --ci, --install or --approve \"<why>\"");
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  main().then((code) => { process.exitCode = code; }, (e) => {
    process.stderr.write(`bieber-forge: ${e.message}\n`);
    // A fault of the gate itself must not keep a person from committing. In CI nobody would see it, so there it fails.
    if (process.argv.includes("--hook")) process.stderr.write("bieber-forge: nothing was checked here because of this.\n");
    process.exitCode = process.argv.includes("--hook") ? 0 : 1;
  });
}
