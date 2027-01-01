// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Writes the machine-enforced part of the setup: hooks, permission rules, and the plugin's own settings.
// Merges into existing files and never removes a rule. Safe to run again: what is not passed stays as it is.
//
//   node apply.mjs --dir <project> [--mode shared|personal]   required the first time, then remembered
//     --prepare                       only choose the mode, before anything else is written
//     --check "<command>"             the command that proves the project works. "none" switches the check off
//     --check-windows "<command>"     only if Windows needs another one
//     --check-timeout <seconds>       default 600
//     --check-ignore "<pattern>"      files that do not matter for the check, for example "*.md". Repeatable
//     --handoff on|off                enable or disable PreCompact snapshot and SessionStart handoff digest
//     --guard on|off                  enable or disable PreToolUse security guard (default: on). Without it, deny rules protect env files
//     --drop-env-rules                remove the deny rules for env files of older setups, which also stop ordinary reads. Ask the user first
//     --gate on|off                   the gate that git runs before a commit and a push, for every tool (default: on)
//     --red "<pattern>"               files where each change needs the yes of a person. Repeatable
//     --holdout external|off          configure external holdout scenarios (default) or disable them
//     --holdout-dir <path>            opt-in repo holdout folder (e.g. .forge-holdouts), guarded by deny rules
//     --arch <file.json>              architecture rules for forge-arch, written to "arch"
//     --ui <file.json>                interface rules for forge-ui, written to "ui"
//     --format "ts,vue=prettier --write {file}"      repeatable
//     --deny "<rule>"  --ask "<rule>"                repeatable permission rules
//     --protect-branch <name>         Claude Code asks before a push to it. Repeatable
//     --level trial|product|production  what the project has to have. The audit then names what is missing (see baseline.mjs)
//     --decline "<point>=<reason>"    a point of that level that the owner does not want. Repeatable
//     --host codex|antigravity|none   run the same hooks in these tools too, and give them the reviewer. Repeatable, remembered
//     --gemini                        create or append @AGENTS.md in GEMINI.md (shared mode only)
//     --no-attribution  --dry-run
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ignored } from "./audit.mjs";
import { validateBaseline } from "./baseline.mjs";
import { covered, envFiles, envGuarded, isOldEnvRule } from "./env-files.mjs";
import { HOSTS, HOST_FILES, hostFiles } from "./hosts.mjs";
import { exists, forgeConfig, git, main, print, readJson, readText } from "./lib.mjs";
import { installGate } from "../templates/hooks/forge-gate.mjs";

const TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "templates", "hooks");
const HOOKS = ["forge-common.mjs", "forge-check.mjs", "forge-format.mjs", "forge-handoff.mjs", "forge-holdout.mjs", "forge-arch.mjs", "forge-guard.mjs", "forge-test-integrity.mjs", "forge-ui.mjs", "forge-pages.mjs", "forge-work.mjs", "forge-status.mjs", "forge-gate.mjs", "forge-host.mjs"];
const SHARED = ".claude/settings.json";
const LOCAL = ".claude/settings.local.json";
const BEGIN = "# bieber-forge: personal setup, not shared";
const END = "# bieber-forge: end";

const shells = (...patterns) => patterns.flatMap((p) => [`Bash(${p})`, `PowerShell(${p})`]);
const SECRET_RULES = ["Read(**/.env)", "Read(**/.env.local)", "Read(**/.env.*.local)", "Read(**/.env.production)"];
const PUSH_RULES = shells("git push --force *", "git push * --force", "git push * --force *", "git push -f *", "git push * -f", "git push * -f *", "git push * +*");
const branchRules = (b) => shells(`git push * ${b}`, `git push * ${b} *`, `git push * *:${b}`, `git push * *:${b} *`);
const holdoutRules = (d) => {
  const winD = d.replace(/\//g, "\\");
  const variants = d === winD ? [d] : [d, winD];
  return [
    `Read(./${d}/**)`, `Edit(./${d}/**)`, `Write(./${d}/**)`,
    ...new Set(variants.flatMap((v) => shells(`* ${v}*`, `*${v}/*`, `*${v}\\*`, `*"${v}*`, `*'${v}*`, `*<${v}*`))),
  ];
};

const hook = (file, timeout, ...args) => ({ type: "command", command: "node", args: [`\${CLAUDE_PROJECT_DIR}/.claude/hooks/${file}`, ...args], timeout });
const isOurs = (h) => h.command === "node" && /\/\.claude\/hooks\/forge-(check|format|handoff|guard)\.mjs$/.test(h.args?.[0] ?? "");

/** Rewrites only our hooks. Everything else in the settings keeps its place. */
function setHooks(settings, wanted) {
  for (const [event, groups] of Object.entries(settings.hooks ?? {})) {
    const kept = groups.map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !isOurs(h)) })).filter((g, i) => g.hooks.length || !groups[i].hooks?.length);
    if (kept.length) settings.hooks[event] = kept; else delete settings.hooks[event];
  }
  for (const [event, matcher, entry] of wanted) ((settings.hooks ??= {})[event] ??= []).push({ ...(matcher ? { matcher } : {}), hooks: [entry] });
  if (settings.hooks && !Object.keys(settings.hooks).length) delete settings.hooks;
}

function addRules(settings, kind, rules) {
  for (const r of rules) {
    const list = ((settings.permissions ??= {})[kind] ??= []);
    if (!list.includes(r)) list.push(r);
  }
}

/** Keeps the indentation and line ends of the file that is there. */
function format(value, old) {
  const indent = old?.match(/^([ \t]+)"/m)?.[1] ?? "  ";
  const text = `${JSON.stringify(value, null, indent)}\n`;
  return old?.includes("\r\n") ? text.replace(/\n/g, "\r\n") : text;
}

/** Hides local setup files from git. Only the block between our two lines is touched. */
function exclude(dir, personal, dry, hosts = []) {
  const p = git(dir, "rev-parse", "--git-path", "info/exclude");
  if (p === null) return null;
  const file = path.resolve(dir, p);
  const old = readText(file) ?? "";
  const eol = old.includes("\r\n") ? "\r\n" : "\n";
  const prefix = (git(dir, "rev-parse", "--show-prefix") ?? "").replace(/[\\*?[\]]/g, "\\$&");
  const allMine = [`/${prefix}.claude/`, `/${prefix}CLAUDE.local.md`, `/${prefix}AGENTS.override.md`, `/${prefix}.claude/HANDOFF.md`, ...Object.values(HOST_FILES).flat().map((f) => `/${prefix}${f}`)];
  const overrideTracked = git(dir, "ls-files", "--error-unmatch", "--", "AGENTS.override.md") !== null;
  const mine = personal
    ? [`/${prefix}.claude/`, `/${prefix}CLAUDE.local.md`, ...(overrideTracked ? [] : [`/${prefix}AGENTS.override.md`]), ...hosts.flatMap((h) => HOST_FILES[h]).map((f) => `/${prefix}${f}`)]
    : [`/${prefix}.claude/HANDOFF.md`];
  const block = old.match(new RegExp(`${BEGIN}\\r?\\n([\\s\\S]*?)${END}(?:\\r?\\n)?`));
  const others = (block?.[1] ?? "").split(/\r?\n/).filter((l) => l && !allMine.includes(l));
  const lines = [...others, ...mine];
  let next = block ? old.replace(block[0], "") : old;
  if (lines.length) next = `${next}${next && !next.endsWith("\n") ? eol : ""}${BEGIN}${eol}${lines.join(eol)}${eol}${END}${eol}`;
  if (next !== old && !dry) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, next); }
  return mine;
}

main(() => {
  const many = { type: "string", multiple: true, default: [] };
  const text = { type: "string" };
  const flag = { type: "boolean" };
  const { values: v } = parseArgs({
    options: {
      dir: { ...text, default: "." }, mode: text, prepare: flag, check: text, "check-windows": text, "check-timeout": text, "check-ignore": many,
      arch: text, ui: text, handoff: text, guard: text, gate: text, red: many, holdout: text, "holdout-dir": text, format: many, deny: many, ask: many, "protect-branch": many, level: text, decline: many, host: many, gemini: flag, "drop-env-rules": flag, "no-attribution": flag, "dry-run": flag,
    }
  });
  const dir = path.resolve(v.dir);
  const dry = Boolean(v["dry-run"]);
  if (!fs.statSync(dir).isDirectory()) throw new Error(`${dir} is not a folder`);

  const before = forgeConfig(dir);
  const mode = v.mode ?? before.mode;
  if (!["shared", "personal"].includes(mode)) throw new Error("--mode must be shared or personal");
  const personal = mode === "personal";
  if (personal && git(dir, "rev-parse", "--git-dir") === null) throw new Error("personal mode needs a git repository, because it hides the setup from git");
  if (v.gemini && personal) throw new Error("--gemini is only supported in shared mode because GEMINI.md is a shared project file");
  const goingShared = !personal && Boolean(before.local);

  // 1. The plugin's own settings.
  // A personal file holds only what differs from the team's file, so later changes by the team still arrive.
  const { mode: _, ...current } = (personal ? before.local : goingShared ? before.config : before.shared) ?? {};
  const forge = { version: 1, mode, ...(personal && before.shared ? {} : { check: null, format: [] }), ...current };
  if (v.check === "none") forge.check = false;
  else if (v.check?.trim()) forge.check = { timeoutSeconds: 600, ...(forge.check || {}), command: v.check.trim() };
  if (v["check-windows"]) { if (!forge.check) throw new Error("--check-windows needs a check command"); forge.check.windows = v["check-windows"]; }
  if (v["check-ignore"].length) { if (!forge.check) throw new Error("--check-ignore needs a check command"); forge.check.ignore = [...new Set([...(forge.check.ignore ?? []), ...v["check-ignore"]])]; }
  if (v["check-timeout"]) {
    const s = Number(v["check-timeout"]);
    if (!Number.isInteger(s) || s < 5 || s > 3600) throw new Error("--check-timeout must be 5 to 3600 seconds");
    if (forge.check) forge.check.timeoutSeconds = s;
  }
  for (const key of ["arch", "ui"]) if (v[key] !== undefined) {
    const rules = readJson(path.resolve(v[key]));
    if (!rules || typeof rules !== "object" || Array.isArray(rules)) throw new Error(`--${key} needs a JSON file with the rules, got "${v[key]}"`);
    forge[key] = rules;
  }
  if (v.handoff !== undefined) {
    if (!["on", "off"].includes(v.handoff)) throw new Error("--handoff must be on or off");
    if (v.handoff === "off") forge.handoff = false;
    else if (personal && before.shared?.handoff === false) forge.handoff = true;
    else delete forge.handoff;
  }
  if (v.guard !== undefined) {
    if (!["on", "off"].includes(v.guard)) throw new Error("--guard must be on or off");
    if (v.guard === "off") forge.guard = false;
    else if (personal && before.shared?.guard === false) { if (!forge.guard || typeof forge.guard !== "object") forge.guard = true; }
    else if (forge.guard === false) delete forge.guard;
  }
  if (v.gate !== undefined) {
    if (!["on", "off"].includes(v.gate)) throw new Error("--gate must be on or off");
    if (v.gate === "off") forge.gate = false;
    else if (personal && before.shared?.gate === false) forge.gate = true;
    else delete forge.gate;
  }
  if (v.level !== undefined) forge.baseline = { ...(personal ? before.shared?.baseline : null), ...forge.baseline, level: v.level };
  for (const d of v.decline) {
    const i = d.indexOf("=");
    if (i < 1 || !d.slice(i + 1).trim()) throw new Error(`--decline needs the form "point=reason", got "${d}"`);
    if (!forge.baseline) throw new Error("--decline needs --level");
    forge.baseline = { ...forge.baseline, declined: { ...forge.baseline.declined, [d.slice(0, i).trim()]: d.slice(i + 1).trim() } };
  }
  const levelErr = validateBaseline(forge.baseline);
  if (levelErr) throw new Error(levelErr.replace("baseline.level", "--level"));
  for (const h of v.host.flatMap((x) => x.split(",")).map((x) => x.trim()).filter((x) => x && x !== "claude")) {
    if (h === "none") { forge.hosts = []; continue; }
    if (!HOSTS.includes(h)) throw new Error(`--host must be ${HOSTS.join(", ")} or none, got "${h}"`);
    forge.hosts = [...new Set([...(forge.hosts ?? []), h])];
  }
  if (v.red.length) forge.redZone = [...new Set([...(forge.redZone ?? (personal ? before.shared?.redZone : null) ?? []), ...v.red])];
  if (v.holdout !== undefined) {
    if (!["external", "off"].includes(v.holdout)) throw new Error("--holdout must be external or off");
    if (v.holdout === "off") forge.holdout = false;
    else forge.holdout = { mode: "external", ...(forge.holdout?.projectId ? { projectId: forge.holdout.projectId } : {}) };
  }
  if (v["holdout-dir"] !== undefined) {
    const raw = v["holdout-dir"].trim();
    if (!raw) throw new Error("--holdout-dir cannot be empty");
    const target = path.resolve(dir, raw);
    const rel = path.relative(dir, target);
    const relPosix = rel.split(path.sep).join("/");
    if (!rel) throw new Error(`--holdout-dir cannot point to the project root, got "${raw}"`);
    const escapes = rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
    if (!escapes) {
      forge.holdout = { mode: "repo", dir: relPosix };
    } else if (path.isAbsolute(raw)) {
      forge.holdout = { mode: "external", dir: target };
    } else {
      throw new Error(`--holdout-dir relative path must stay inside the repo, got "${raw}"`);
    }
  }
  for (const f of v.format) {
    const i = f.indexOf("=");
    const command = f.slice(i + 1).trim();
    if (i < 1 || !command.includes("{file}")) throw new Error(`--format needs the form "ext,ext=command {file}", got "${f}"`);
    const ext = f.slice(0, i).split(",").map((x) => x.trim().replace(/^\./, "")).filter(Boolean);
    // One formatter for each kind of file: a new one takes over from the old one.
    forge.format = [...(forge.format ?? []).map((x) => ({ ...x, ext: x.ext.filter((e) => !ext.includes(e)) })).filter((x) => x.ext.length), { ext, command }];
  }

  // 2. Settings of Claude Code.
  const files = { [SHARED]: readJson(path.join(dir, SHARED)), [LOCAL]: readJson(path.join(dir, LOCAL)) };
  const target = personal ? LOCAL : SHARED;
  const settings = (files[target] ??= {});
  const active = { ...(personal ? before.shared : {}), ...forge };
  let guarded = false;
  if (!v.prepare) {
    const wanted = active.check === false ? [] : [
      ["SessionStart", "startup|clear", hook("forge-check.mjs", 60, "--baseline")],
      ["Stop", null, hook("forge-check.mjs", (active.check?.timeoutSeconds ?? 600) + 60)],
    ];
    if (active.format?.length) wanted.push(["PostToolUse", "Edit|Write|MultiEdit", hook("forge-format.mjs", 60)]);
    if (active.handoff !== false) wanted.push(["PreCompact", null, hook("forge-handoff.mjs", 30, "--precompact")]);
    if (active.guard !== false) wanted.push(["PreToolUse", "Read|Grep|Write|Edit|MultiEdit|Bash|PowerShell", hook("forge-guard.mjs", 15)]);
    const teamHasHooks = personal && Object.values(files[SHARED]?.hooks ?? {}).flat().some((g) => (g.hooks ?? []).some(isOurs));
    setHooks(settings, teamHasHooks ? [] : wanted);
    if (goingShared && files[LOCAL]) setHooks(files[LOCAL], []);
    const holdoutDenies = active.holdout?.mode === "repo" ? holdoutRules(active.holdout.dir || ".forge-holdouts") : [];
    addRules(settings, "deny", [...PUSH_RULES, ...holdoutDenies, ...v.deny]);
    // The guard keeps env files unread. Deny rules do it only where the guard does not run, because any Read rule makes
    // Claude Code refuse "cd src; cat a.js". Rules that are there stay until somebody passes --drop-env-rules.
    guarded = envGuarded(Object.values(files), active);
    if (!guarded) {
      if (v["drop-env-rules"]) throw new Error("--drop-env-rules needs the guard, or nothing would protect the env files");
      addRules(settings, "deny", SECRET_RULES);
      addRules(settings, "deny", envFiles(dir).filter((e) => !e.tracked && !covered(e.file, settings.permissions.deny)).map((e) => `Read(./${e.file})`));
    } else if (v["drop-env-rules"]) settings.permissions.deny = settings.permissions.deny.filter((r) => !isOldEnvRule(r));
    // One exact command, so that a session can keep the handoff up to date without a question.
    if (active.handoff !== false) addRules(settings, "allow", ["Bash", "PowerShell"].map((t) => `${t}(node .claude/hooks/forge-handoff.mjs --from HANDOFF.draft.md)`));
    // A person may ask for a push to the main branch, so it is a question and not a refusal.
    addRules(settings, "ask", [...v.ask, ...v["protect-branch"].flatMap(branchRules).filter((r) => !settings.permissions.deny.includes(r)), ...v.red.map((p) => `Edit(./${p.replace(/^\.?\//, "")})`)]);
    if (v["no-attribution"]) settings.attribution = { ...settings.attribution, commit: "", pr: "" };
  }
  // 3. Write.
  const hosts = (active.hosts ?? []).filter((h) => HOSTS.includes(h));
  // Read first: a broken hooks file of theirs must stop us before anything is written.
  const hostPlan = v.prepare ? [] : HOSTS.map((host) => [host, hostFiles(dir, host, hosts.includes(host) ? active : null)]);
  const hidden = exclude(dir, personal, dry, hosts);
  const report = [];
  const warnings = [];
  const write = (rel, content) => {
    const old = readText(path.join(dir, rel));
    report.push({ file: rel, change: old === null ? "create" : old === content ? "same" : "update" });
    if (dry || old === content) return;
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  };
  const forgeFile = personal ? ".claude/forge.local.json" : ".claude/forge.json";
  write(forgeFile, format(forge, readText(path.join(dir, forgeFile))));
  if (goingShared) { report.push({ file: ".claude/forge.local.json", change: "delete" }); if (!dry) fs.rmSync(path.join(dir, ".claude/forge.local.json"), { force: true }); }
  for (const [rel, value] of Object.entries(files)) {
    if (value && (Object.keys(value).length || exists(dir, rel))) write(rel, format(value, readText(path.join(dir, rel))));
  }
  if (!v.prepare) for (const f of HOOKS) {
    const rel = `.claude/hooks/${f}`;
    if (personal && git(dir, "ls-files", "--error-unmatch", "--", rel) !== null) continue; // the team's copy
    write(rel, readText(path.join(TEMPLATES, f)));
  }
  for (const [host, files] of hostPlan) {
    for (const f of files) {
      if (personal && git(dir, "ls-files", "--error-unmatch", "--", f.file) !== null) {
        if (forge.hosts?.includes(host)) warnings.push(`${f.file} belongs to the team, so ${host} does not run the hooks of your personal setup.`);
        continue;
      }
      if (f.value || f.text) write(f.file, f.text ?? format(f.value, readText(path.join(dir, f.file))));
      else { report.push({ file: f.file, change: "delete" }); if (!dry) fs.rmSync(path.join(dir, f.file), { force: true }); }
    }
  }
  if (report.some((r) => r.file === ".codex/hooks.json" && /create|update/.test(r.change))) warnings.push("Codex runs new or changed hooks only after a person looked at them: open Codex in this project and type /hooks.");
  if (!v.prepare && hidden !== null) {
    const gate = installGate(dir, { remove: active.gate === false, dry, personal });
    report.push(...gate.files.filter((f) => active.gate !== false || f.change !== "same"));
    if (active.gate !== false) warnings.push(...gate.warnings);
  }
  if (v.gemini && !v.prepare) {
    const geminiPath = path.join(dir, "GEMINI.md");
    const agentsPath = path.join(dir, "AGENTS.md");
    const sameFile = (() => { try { return fs.realpathSync.native(geminiPath) === fs.realpathSync.native(agentsPath); } catch { return false; } })();
    const oldGemini = readText(geminiPath);
    const eol = oldGemini?.includes("\r\n") ? "\r\n" : "\n";
    const alreadyLinked = sameFile || (oldGemini !== null && /(?:^|\s)@(?:\.\/)?AGENTS\.md\b/m.test(oldGemini));
    const nextGemini = oldGemini === null
      ? `@AGENTS.md${eol}`
      : alreadyLinked
        ? oldGemini
        : `${oldGemini}${oldGemini && !oldGemini.endsWith("\n") ? eol : ""}@AGENTS.md${eol}`;
    write("GEMINI.md", nextGemini);
  }

  if (guarded) {
    const old = Object.entries(files).filter(([, s]) => s?.permissions?.deny?.some(isOldEnvRule)).map(([rel]) => rel);
    if (old.length) warnings.push(`${old.join(", ")} still has deny rules for env files. forge-guard.mjs protects them now, and the rules make Claude Code refuse ordinary reads such as "cd src; cat a.js". Ask the user, then run apply.mjs --drop-env-rules.`);
    const loose = hidden === null ? [] : envFiles(dir).filter((e) => !e.tracked && !ignored(dir, e.file)).map((e) => e.file);
    if (loose.length) warnings.push(`git does not ignore ${loose.join(", ")}, so a search through the whole project can show the values. Add them to .gitignore.`);
  }

  if (!personal && hidden !== null && !dry) {
    const lost = report.filter((r) => r.change !== "delete" && r.file !== LOCAL && !r.file.startsWith(".git/") && ignored(dir, r.file)).map((r) => r.file);
    if (lost.length) warnings.push(`git ignores ${lost.join(", ")}, so teammates do not get them. Allow them in .gitignore, for example with "!.claude/hooks/".`);
    if (exists(dir, LOCAL) && !ignored(dir, LOCAL)) warnings.push(`${LOCAL} is personal. Add it to .gitignore.`);
    const handoffIgnore = git(dir, "-c", "core.quotePath=false", "check-ignore", "-v", "--", ".claude/HANDOFF.md") ?? "";
    if (!/^(?:.*\/)?\.gitignore:\d+:(?!!)/.test(handoffIgnore)) warnings.push(".claude/HANDOFF.md is local. Add it to .gitignore so fresh clones and teammates keep it untracked.");
  }
  print({ dryRun: dry, mode, files: report, hiddenFromGit: hidden ?? [], warnings, forge, settings });
});
