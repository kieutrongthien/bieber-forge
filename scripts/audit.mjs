// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Checks the agent setup of a project. Read-only. Prints JSON findings.
// Exit code: 0 = no errors, 2 = at least one error.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { covered, envFiles, springSecrets } from "./env-files.mjs";
import { exists, forgeConfig, git, listFiles, main, print, readJson, readText } from "./lib.mjs";

const CODEX_LIMIT = 32 * 1024;
const LINE_LIMIT = 200;
const TODO = /\[FILL:/;
/** Plugins with their own process or style in every session. Matched against the part of the id before the @. */
const PROCESS_PLUGINS = /^(superpowers|ponytail|caveman|mattpocock-skills|bmad[\w-]*|gsd|get-shit-done|compound-engineering|gstack|spec-kit)$/i;

export function audit(dir) {
  const findings = [];
  const add = (level, code, file, message, fix) => findings.push({ level, code, file, message, fix });
  const files = listFiles(dir);
  const text = (f) => readText(path.join(dir, f));

  const instructions = ["AGENTS.md", "CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md", "GEMINI.md"].filter((f) => exists(dir, f));
  const claudeFiles = instructions.filter((f) => /CLAUDE/.test(f));

  if (!instructions.length) add("error", "no-instructions", null, "No AGENTS.md or CLAUDE.md at the project root.", "Run /bieber-forge:init.");
  if (exists(dir, "AGENTS.md") && !claudeFiles.some((f) => loads(dir, f, "AGENTS.md"))) {
    const hiding = claudeFiles[0] ?? parentClaude(dir);
    if (hiding) add("error", "agents-md-ignored", hiding, "Claude Code skips AGENTS.md here, because this file exists and nothing imports AGENTS.md.",
      claudeFiles[0] ? `Add a line "@${hiding.startsWith(".claude/") ? "../" : ""}AGENTS.md" to ${hiding}.` : 'Add a CLAUDE.md here with the line "@AGENTS.md".');
  }

  for (const f of instructions) {
    const body = text(f) ?? "";
    const lines = body.split("\n").length;
    const bytes = Buffer.byteLength(body);
    if (f === "AGENTS.md" && bytes > CODEX_LIMIT) add("error", "too-big-for-codex", f, `${bytes} bytes. Codex stops reading at ${CODEX_LIMIT} bytes by default, so the end of the file is lost.`, "Move detail to docs/ and leave a pointer.");
    if (lines > LINE_LIMIT || bytes > 20000) add("warn", "too-long", f, `${lines} lines, ${bytes} bytes, loaded in every session.`, "Move detail to docs/ or .claude/rules/ and leave a pointer.");
    if (TODO.test(body)) add("error", "placeholder", f, "A template placeholder [FILL: ...] was left in the file.", "Fill it in or delete the line.");
    for (const { ref, sure } of deadReferences(dir, f, body, files)) {
      add(sure ? "error" : "warn", "dead-reference", f, `Points to "${ref}", which does not exist.`, sure ? "Fix the path or delete the line." : "Fix the path, or leave it if the file is meant to be created later.");
    }
  }

  const agentSkills = files.filter((f) => /^\.agents\/skills\/[^/]+\/SKILL\.md$/.test(f)).map((f) => f.split("/")[2]);
  const missing = agentSkills.filter((s) => !exists(dir, ".claude/skills", s, "SKILL.md"));
  if (missing.length) add("error", "skills-not-loaded", ".agents/skills", `Claude Code does not read .agents/. Not visible to it: ${missing.join(", ")}.`, "Copy or link these folders into .claude/skills/.");

  const skillDir = path.join(dir, ".claude/skills");
  for (const name of fs.existsSync(skillDir) ? fs.readdirSync(skillDir) : []) {
    const f = `.claude/skills/${name}/SKILL.md`;
    const body = text(f);
    if (body === null) continue;
    const front = body.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
    if (!front || !/^description:\s*\S/m.test(front)) add("error", "skill-no-description", f, "The skill has no description, so the agent cannot know when to use it.", "Add a description to the front matter.");
    if (TODO.test(body)) add("error", "placeholder", f, "A template placeholder [FILL: ...] was left in the file.", "Fill it in or delete the line.");
  }

  const systems = [[".ai-os", "AI-OS"], [".specify", "spec-kit"], [".superpowers", "Superpowers"], ["docs/superpowers", "Superpowers"], [".trae", "Trae"], ["openspec", "OpenSpec"]]
    .filter(([p]) => exists(dir, p)).map(([, n]) => n);
  const unique = [...new Set(systems)];
  if (unique.length > 1) add("warn", "several-processes", null, `Traces of several process systems: ${unique.join(", ")}.`, "Choose one home for specs and plans, and say so in AGENTS.md.");

  const settings = {};
  for (const f of [".claude/settings.json", ".claude/settings.local.json"]) {
    try { settings[f] = readJson(path.join(dir, f)); } catch (e) { add("error", "bad-json", f, e.message, "Fix the syntax. Claude Code ignores the file until then."); }
  }
  const all = Object.values(settings).filter(Boolean);
  for (const id of processPlugins([settings[".claude/settings.local.json"], settings[".claude/settings.json"]])) {
    add("warn", "other-process-plugin", id, "This plugin brings its own process or style, so the agent follows two at once and pays for both.", `Ask the user. To switch it off for this project only: claude plugin disable ${id} --scope local`);
  }
  const isRepo = git(dir, "rev-parse", "--git-dir") !== null;
  for (const [f, s] of Object.entries(settings)) {
    for (const ref of new Set(hookFiles(s))) {
      if (!exists(dir, ref)) add("error", "hook-missing", f, `A hook runs "${ref}", which does not exist.`, "Run apply.mjs again, or remove the hook.");
      else if (f.endsWith("settings.json") && isRepo && ignored(dir, ref)) add("error", "hook-not-shared", ref, "The shared settings run this file, but git ignores it, so teammates do not get it and see an error at every stop.", "Take it out of .gitignore or .git/info/exclude and commit it.");
    }
  }

  let forge = { mode: null, config: {} };
  try { forge = forgeConfig(dir); } catch (e) { add("error", "bad-json", ".claude/forge.json", e.message, "Fix the syntax."); }
  const check = forge.config.check;
  const hasStop = all.some((s) => (s.hooks?.Stop ?? []).length);
  const code = files.some((f) => /\.(ts|tsx|js|jsx|mjs|vue|php|java|kt|rs|go|py|cs|gd)$/.test(f) && !f.startsWith(".claude/"));
  if (check?.command && !hasStop) add("error", "check-not-wired", ".claude/forge.json", "A check command is set, but no Stop hook runs it.", "Run apply.mjs again.");
  else if (!check?.command && check !== false && (code || !hasStop) && !(hasStop && !forge.mode)) add("warn", "no-check", null, "Nothing makes the agent run the project's checks before it stops.", "Wire the check command with /bieber-forge:doctor.");
  if (!isRepo) add("warn", "no-git", null, "This folder is not a git repository, so there is no history to go back to.", "Run git init.");

  const denies = all.flatMap((s) => s.permissions?.deny ?? []);
  const env = envFiles(dir);
  for (const e of env.filter((x) => x.tracked)) {
    const personal = /^\.env(\.local|\..+\.local)?$/.test(path.posix.basename(e.file));
    if (personal) add("error", "secret-tracked", e.file, "This env file is tracked by git.", "Ask the user. Usually: git rm --cached, add it to .gitignore, and change any real credential in it.");
    else if (e.keys.length) add("warn", "secret-tracked", e.file, `Committed on purpose, it seems, but these keys have a value: ${e.keys.join(", ")}.`, "Ask the user if the values are real. Do not remove the file: the build may need it.");
  }
  const open = env.filter((e) => !e.tracked && !covered(e.file, denies)).map((e) => e.file);
  if (open.length) add("warn", "secret-readable", open.join(", "), "The project settings let the agent read these env files.", "Run apply.mjs again: it adds a deny rule for each. Rules in the user settings are not visible to this check.");
  for (const s of springSecrets(dir, files)) add("warn", "secret-in-config", s.file, `These keys have a literal value: ${s.keys.join(", ")}.`, "Move real credentials to environment variables.");

  const brief = ["docs/project-brief.md", ".claude/project-brief.md"].find((f) => exists(dir, f)) ?? null;
  const questions = brief ? (text(brief).match(/\[OPEN\]/g) ?? []).length : 0;
  if (questions) add("error", "brief-open", brief, `${questions} question(s) still marked [OPEN].`, "Finish the interview.");
  if (brief && TODO.test(text(brief))) add("error", "placeholder", brief, "A template placeholder [FILL: ...] was left in the file.", "Fill it in or delete the line.");

  return { mode: forge.mode, brief, briefConfirmed: brief ? /^Status:\s*confirmed/m.test(text(brief)) : false, instructions, check: check?.command ?? null,
    errors: findings.filter((f) => f.level === "error").length, warnings: findings.filter((f) => f.level === "warn").length, findings };
}

/** Enabled plugins that compete with this one. The project's settings win over the user's. */
function processPlugins(project) {
  let user = null;
  try { user = readJson(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "settings.json")); } catch { /* not the project's problem */ }
  const enabled = {};
  for (const s of [user, ...project.toReversed()]) Object.assign(enabled, s?.enabledPlugins);
  return Object.keys(enabled).filter((id) => enabled[id] && PROCESS_PLUGINS.test(id.split("@")[0]));
}

const same = (a, b) => { try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return false; } };

/** An @import is resolved from the folder of the file it stands in. A link to the target counts too. */
function loads(dir, file, target) {
  const goal = path.join(dir, target);
  if (same(path.join(dir, file), goal)) return true;
  const body = readText(path.join(dir, file)) ?? "";
  return [...body.matchAll(/(?:^|\s)@([\w./~-]+\.md)\b/gm)].some((m) => same(path.resolve(path.dirname(path.join(dir, file)), m[1]), goal));
}

function parentClaude(dir) {
  for (let d = path.dirname(dir); ; d = path.dirname(d)) {
    for (const f of ["CLAUDE.md", "CLAUDE.local.md", ".claude/CLAUDE.md"]) {
      if (exists(d, f) && !(d === os.homedir() && f.startsWith(".claude/"))) return path.join(d, f);
    }
    if (d === path.dirname(d)) return null;
  }
}

/** Project files that hooks run, also those a hook script of this plugin imports. */
function hookFiles(s) {
  const hooks = Object.values(s?.hooks ?? {}).flat().flatMap((m) => m?.hooks ?? []).filter((h) => h.type === "command" && h.command);
  const list = hooks.map((h) => [h.command, ...(h.args ?? [])].join(" ").match(/\$\{?CLAUDE_PROJECT_DIR\}?"?\/([\w./-]+)/)?.[1]).filter(Boolean);
  if (list.some((f) => /forge-\w+\.mjs$/.test(f))) list.push(".claude/hooks/forge-common.mjs");
  return list;
}

export const ignored = (dir, file) => git(dir, "check-ignore", "-q", "--", file) !== null && git(dir, "ls-files", "--error-unmatch", "--", file) === null;

/**
 * Local paths that do not exist. Links and imports are certain. A path in inline code may be an example
 * or a name in another system, so it counts only when its first folder exists here, and as a warning.
 */
function deadReferences(dir, file, body, files) {
  const prose = body.replace(/^(```|~~~)[\s\S]*?^\1/gm, "").replace(/<!--[\s\S]*?-->/g, "");
  const refs = new Map();
  const code = prose.replace(/`[^`\n]*`/g, "");
  for (const m of code.matchAll(/\]\((?!https?:|mailto:|#)([^)\s#]+)(?:#[^)]*)?\)/g)) refs.set(m[1], true);
  for (const m of code.matchAll(/(?:^|\s)@((?:\.{0,2}\/)*[\w.-]+(?:\/[\w.-]+)*\.md)\b/gm)) refs.set(m[1], true);
  for (const m of prose.matchAll(/`([^`\s]+)`/g)) {
    const r = m[1].replace(/:\d+(-\d+)?$/, "");
    if (refs.has(r) || !r.includes("/") || !/^[\w./-]+$/.test(r) || /^[/~]|^\.\./.test(r)) continue;
    const first = r.replace(/^\.\//, "").split("/")[0];
    if (!/\.[a-z]{1,5}$/i.test(r) && !r.startsWith(".")) continue;
    if (first.startsWith(".") || exists(dir, first)) refs.set(r, false);
  }
  const base = path.dirname(path.join(dir, file));
  return [...refs].map(([ref, sure]) => ({ ref, sure })).filter(({ ref }) => {
    if (/[*{}<>$]|NNN|YYYY|\.\.\./.test(ref)) return false;
    let clean = ref;
    try { clean = decodeURIComponent(ref); } catch { /* keep as written */ }
    const rel = path.posix.normalize(clean).replace(/\/$/, "");
    if (rel === ".claude/HANDOFF.md") return false;
    if (exists(dir, clean) || fs.existsSync(path.resolve(base, clean))) return false;
    if (rel.startsWith("..")) return false;
    if (files.some((f) => f.endsWith(`/${rel}`) || f.includes(`/${rel}/`))) return false;
    return git(dir, "check-ignore", "-q", "--", rel) === null;
  });
}

if (process.argv[1]?.endsWith("audit.mjs")) main(() => {
  const result = audit(path.resolve(process.argv[2] ?? "."));
  print(result);
  process.exitCode = result.errors ? 2 : 0;
});
