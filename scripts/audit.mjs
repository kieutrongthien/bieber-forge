// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Checks the agent setup of a project. Read-only. Prints JSON findings.
// Exit code: 0 = no errors, 2 = at least one error.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { matcher } from "../templates/hooks/forge-common.mjs";
import { COPIED, LEVELS, baseline, missingPoints, validateBaseline } from "./baseline.mjs";
import { validateRoadmapDag } from "./dag-lib.mjs";
import { docsMap, planFolders } from "./docs-map.mjs";
import { covered, envFiles, envGuarded, springSecrets } from "./env-files.mjs";
import { exists, forgeConfig, git, listFiles, main, posix, print, readJson, readText } from "./lib.mjs";
import { parseRoadmap } from "./roadmap-lib.mjs";
import { HOSTS, HOST_FILES } from "./hosts.mjs";
import { deadCommands } from "./stale.mjs";
import { collectLoopSliceMap, collectSliceCommits, hasSliceEvidence, readHoldoutMetadata } from "./trace-matrix.mjs";

const CODEX_LIMIT = 32 * 1024;
const LINE_LIMIT = 200;
const UNSCOPED_RULES_TOKEN_LIMIT = 2000;
const MCP_BLOAT_COUNT = 5;
const LOCAL_CLI_MCP = /^(git|github|filesystem|fs|shell|terminal|bash|command)$/i;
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
  if (exists(dir, "AGENTS.md") && exists(dir, "GEMINI.md") && !loads(dir, "GEMINI.md", "AGENTS.md")) {
    add("error", "gemini-md-unlinked", "GEMINI.md", "Gemini CLI / Antigravity reads GEMINI.md here, but it does not import AGENTS.md.", 'Add a line "@AGENTS.md" to GEMINI.md or run apply.mjs --gemini.');
  }

  for (const f of instructions) {
    const body = text(f) ?? "";
    const lines = body.split("\n").length;
    const bytes = Buffer.byteLength(body);
    if (f === "AGENTS.md" && bytes > CODEX_LIMIT) add("error", "too-big-for-codex", f, `${bytes} bytes. Codex stops reading at ${CODEX_LIMIT} bytes by default, so the end of the file is lost.`, "Move detail to docs/ and leave a pointer.");
    if (lines > LINE_LIMIT || bytes > 20000) add("warn", "too-long", f, `${lines} lines, ${bytes} bytes, loaded in every session.`, "Move detail to docs/ or .claude/rules/ and leave a pointer.");
    if (TODO.test(body)) add("error", "placeholder", f, "A template placeholder [FILL: ...] was left in the file.", "Fill it in or delete the line.");
    const cleanBody = body.replace(/^(```|~~~)[\s\S]*?^\1/gm, "").replace(/<!--[\s\S]*?-->/g, "").replace(/`[^`\n]+`/g, "");
    if (
      /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(cleanBody)
      || /^(?:Current|Last)\s+(?:commit|updated)\s*:/mi.test(cleanBody)
      || /^##\s+(?:Current\s+Status|Now)\b/mi.test(cleanBody)
    ) {
      add("warn", "cache-buster-in-instructions", f, "Volatile timestamp, commit, or live status inside an always-loaded instruction file invalidates prefix prompt caches.", "Move volatile session state to .claude/HANDOFF.md and keep instruction files static.");
    }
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
  const archErr = validateArch(forge.config.arch);
  if (archErr) {
    const archFile = forge.local?.arch !== undefined ? ".claude/forge.local.json" : ".claude/forge.json";
    add("error", "arch-config-invalid", archFile, `Invalid arch fitness config: ${archErr}.`, `Fix the arch section in ${archFile} (maxFileLines, noCycles, ignore, layers).`);
  }
  const guardErr = validateGuard(forge.config.guard);
  if (guardErr) {
    const guardFile = forge.local?.guard !== undefined ? ".claude/forge.local.json" : ".claude/forge.json";
    add("error", "guard-config-invalid", guardFile, `Invalid guard config: ${guardErr}.`, `Fix the guard section in ${guardFile} (secrets, exfiltration, allowPaths).`);
  }
  const tiErr = validateTestIntegrity(forge.config.testIntegrity);
  if (tiErr) {
    const tiFile = forge.local?.testIntegrity !== undefined ? ".claude/forge.local.json" : ".claude/forge.json";
    add("error", "test-integrity-config-invalid", tiFile, `Invalid testIntegrity config: ${tiErr}.`, `Fix the testIntegrity section in ${tiFile} (forbidWeakening, forbidSuppressions, mutate, maxMutants, minKillRate, ignore).`);
  }
  const uiErr = validateUi(forge.config.ui);
  if (uiErr) {
    const uiFile = forge.local?.ui !== undefined ? ".claude/forge.local.json" : ".claude/forge.json";
    add("error", "ui-config-invalid", uiFile, `Invalid ui craft config: ${uiErr}.`, `Fix the ui section in ${uiFile} (include, ignore, tokenFiles, forbidRawColors, forbidAiSlop, requireA11y, requireReducedMotion, command, timeoutSeconds).`);
  }
  for (const host of (Array.isArray(forge.config.hosts) ? forge.config.hosts : []).filter((h) => HOSTS.includes(h))) {
    const [hooks] = HOST_FILES[host];
    if (!text(hooks)?.includes("forge-host.mjs")) add("error", "host-not-wired", hooks, `The project wants its hooks in ${host}, but this file does not run them.`, "Run apply.mjs again.");
  }
  const levelErr = validateBaseline(forge.config.baseline);
  if (levelErr) add("error", "baseline-config-invalid", ".claude/forge.json", `Invalid baseline config: ${levelErr}.`, `Set it with apply.mjs --level <${LEVELS.join("|")}>, and --decline "<point>=<reason>" for what the owner does not want.`);
  const hasStop = all.some((s) => (s.hooks?.Stop ?? []).length);
  const code = files.some((f) => /\.(ts|tsx|js|jsx|mjs|vue|php|java|kt|rs|go|py|cs|gd)$/.test(f) && !f.startsWith(".claude/"));
  if (check?.command && !hasStop) add("error", "check-not-wired", ".claude/forge.json", "A check command is set, but no Stop hook runs it.", "Run apply.mjs again.");
  else if (!check?.command && check !== false && (code || !hasStop) && !(hasStop && !forge.mode)) add("warn", "no-check", null, "Nothing makes the agent run the project's checks before it stops.", "Wire the check command with /bieber-forge:doctor.");
  if (!isRepo) add("warn", "no-git", null, "This folder is not a git repository, so there is no history to go back to.", "Run git init.");

  const denies = all.flatMap((s) => s.permissions?.deny ?? []);
  const sharedDenies = settings[".claude/settings.json"]?.permissions?.deny ?? [];
  const holdoutDenies = forge.mode === "shared" ? sharedDenies : denies;
  const repoHoldout = forge.config.holdout?.mode === "repo"
    ? (forge.config.holdout.dir || ".forge-holdouts").replace(/\\/g, "/").replace(/^\.\/+|\/+$/g, "")
    : exists(dir, ".forge-holdouts") ? ".forge-holdouts" : null;
  if (repoHoldout) {
    const winHoldout = repoHoldout.replace(/\//g, "\\");
    const hasRead = holdoutDenies.includes(`Read(./${repoHoldout}/**)`);
    const hasEdit = holdoutDenies.includes(`Edit(./${repoHoldout}/**)`);
    const hasWrite = holdoutDenies.includes(`Write(./${repoHoldout}/**)`);
    const hasBash = holdoutDenies.includes(`Bash(*${repoHoldout}/*)`);
    const hasPs = holdoutDenies.includes(`PowerShell(*${winHoldout}\\*)`);
    if (!hasRead || !hasEdit || !hasWrite || !hasBash || !hasPs) {
      add("error", "holdout-unprotected", repoHoldout, `Repo holdout folder "${repoHoldout}" is missing required hardened Read/Edit/Write/Bash/PowerShell deny rules${forge.mode === "shared" ? " in .claude/settings.json" : ""}, so the builder agent can peek at or alter holdout tests.`, `Run apply.mjs --dir . --holdout-dir ${repoHoldout} (or switch to external mode with --holdout external).`);
    }
  }
  const env = envFiles(dir);
  for (const e of env.filter((x) => x.tracked)) {
    const personal = /^\.env(\.local|\..+\.local)?$/.test(path.posix.basename(e.file));
    if (personal) add("error", "secret-tracked", e.file, "This env file is tracked by git.", "Ask the user. Usually: git rm --cached, add it to .gitignore, and change any real credential in it.");
    else if (e.keys.length) add("warn", "secret-tracked", e.file, `Committed on purpose, it seems, but these keys have a value: ${e.keys.join(", ")}.`, "Ask the user if the values are real. Do not remove the file: the build may need it.");
  }
  const open = env.filter((e) => !e.tracked && !covered(e.file, denies)).map((e) => e.file);
  if (open.length && !envGuarded(all, forge.config)) add("warn", "secret-readable", open.join(", "), "The project settings let the agent read these env files.", "Run apply.mjs again: it lets forge-guard.mjs protect them, or adds deny rules if the guard is off. Rules in the user settings are not visible to this check.");
  else if (isRepo) {
    const loose = open.filter((f) => !ignored(dir, f));
    if (loose.length) add("warn", "secret-readable", loose.join(", "), "git does not ignore these env files, so a search through the whole project can show their values, and git add takes them.", "Add them to .gitignore.");
  }
  for (const s of springSecrets(dir, files)) add("warn", "secret-in-config", s.file, `These keys have a literal value: ${s.keys.join(", ")}.`, "Move real credentials to environment variables.");

  const brief = ["docs/project-brief.md", ".claude/project-brief.md"].find((f) => exists(dir, f)) ?? null;
  const questions = brief ? (text(brief).match(/\[OPEN\]/g) ?? []).length : 0;
  if (questions) add("error", "brief-open", brief, `${questions} question(s) still marked [OPEN].`, "Finish the interview.");
  if (brief && TODO.test(text(brief))) add("error", "placeholder", brief, "A template placeholder [FILL: ...] was left in the file.", "Fill it in or delete the line.");

  const docRoot = forge.mode === "personal" ? ".claude" : "docs";
  const roadmap = exists(dir, docRoot, "roadmap.md") ? `${docRoot}/roadmap.md` : ["docs/roadmap.md", ".claude/roadmap.md"].find((f) => exists(dir, f)) ?? null;
  const roadmapText = roadmap ? (text(roadmap) ?? "").replace(/<!--[\s\S]*?-->/g, "") : "";
  const cleanId = (raw) => raw?.replace(/^[`*\s]+|[`*\s:]+$/g, "") || null;
  const isSliceDone = (id) => {
    const clean = cleanId(id);
    if (!clean || !roadmapText) return false;
    const esc = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`^\\|\\s*[\`*]*${esc}[\`*]*\\s*\\|[^\\n]*\\|\\s*[\`*]*done[\`*]*\\s*\\|`, "mi").test(roadmapText);
  };

  for (const name of ["architecture.md", "design-system.md", "roadmap.md"]) {
    const rel = `${docRoot}/${name}`;
    if (exists(dir, rel) && TODO.test(text(rel) ?? "")) {
      add("error", "placeholder", rel, "A template placeholder [FILL: ...] was left in the file.", "Fill it in or delete the line.");
    }
  }

  if (exists(dir, ".claude/HANDOFF.md")) {
    if (isRepo && git(dir, "ls-files", "--error-unmatch", "--", ".claude/HANDOFF.md") !== null) {
      add("error", "handoff-tracked", ".claude/HANDOFF.md", ".claude/HANDOFF.md is tracked by git. It should stay local so handoffs never dirty branches or cause merge conflicts.", "Run git rm --cached .claude/HANDOFF.md and add .claude/HANDOFF.md to .gitignore.");
    }
    const handoffText = text(".claude/HANDOFF.md") ?? "";
    if (TODO.test(handoffText)) add("error", "placeholder", ".claude/HANDOFF.md", "A template placeholder [FILL: ...] was left in the file.", "Run /bieber-forge:handoff to fill it in.");
    const handoffLines = handoffText.replace(/\r?\n$/, "").split(/\r?\n/).length;
    if (handoffLines > 100) add("warn", "handoff-too-long", ".claude/HANDOFF.md", `${handoffLines} lines. Keep .claude/HANDOFF.md under 80 lines so any agent can boot fast.`, "Run /bieber-forge:handoff to compact it.");
    const state = (handoffText.match(/^State:\s*(\S+)/mi)?.[1] ?? "").toLowerCase();
    if (state === "active") {
      const sliceId = cleanId(handoffText.match(/^Slice:\s*([`*]*[A-Za-z0-9._-]+[`*]*)/mi)?.[1]);
      let staleReason = isSliceDone(sliceId) ? `Points to Slice ${sliceId}, which is already marked done in ${roadmap}.` : null;
      if (!staleReason && isRepo) {
        try {
          const handoffMtime = fs.statSync(path.join(dir, ".claude/HANDOFF.md")).mtimeMs;
          const top = git(dir, "rev-parse", "--show-toplevel") ?? dir;
          const headTimeSec = Number((git(dir, "log", "-1", "--format=%ct", "--", ".") ?? "").trim() || 0);
          if (headTimeSec > 0 && headTimeSec * 1000 > handoffMtime + 1000) {
            staleReason = "Newer commits landed after .claude/HANDOFF.md was updated.";
          } else {
            const raw = git(dir, "status", "--porcelain=v1", "-z", "-uall", "--", ".") ?? "";
            const parts = raw.split("\0");
            const newer = [];
            for (let i = 0; i < parts.length; i++) {
              const rec = parts[i];
              if (!rec || rec.length < 4) continue;
              const xy = rec.slice(0, 2);
              const f = rec.slice(3);
              if (xy.includes("R") || xy.includes("C")) i++;
              if (!f || f === ".claude/HANDOFF.md" || f.endsWith("/.claude/HANDOFF.md")) continue;
              const full = path.resolve(top, f);
              try {
                if (fs.lstatSync(full).mtimeMs > handoffMtime) newer.push(f);
              } catch {
                if (xy.includes("D")) {
                  try { if (fs.lstatSync(path.dirname(full)).mtimeMs > handoffMtime) newer.push(f); } catch { /* ignore */ }
                }
              }
            }
            if (newer.length) staleReason = `Code changed since .claude/HANDOFF.md was updated (${newer.slice(0, 3).join(", ")}).`;
          }
        } catch { /* ignore stat errors */ }
      }
      if (staleReason) add("warn", "handoff-stale", ".claude/HANDOFF.md", staleReason, "Run /bieber-forge:handoff to refresh it.");
    }
  }

  if (brief && roadmap) {
    const briefNoComments = (text(brief) ?? "").replace(/<!--[\s\S]*?-->/g, "");
    const reqs = [...new Set(briefNoComments.match(/\bREQ-\d+\b/g) ?? [])];
    const missingReqs = reqs.filter((id) => !new RegExp(`\\b${id}\\b`).test(roadmapText));
    if (missingReqs.length) add("warn", "roadmap-req-orphan", roadmap, `Brief requirement(s) not mapped in ${roadmap}: ${missingReqs.join(", ")}.`, `Map each requirement to a Slice or mark it deferred in ${roadmap}.`);
  }
  if (roadmap) {
    const parsedRoadmap = parseRoadmap(text(roadmap) ?? "");
    for (const err of validateRoadmapDag(parsedRoadmap).errors) {
      const fix = err.code === "roadmap-duplicate-slice"
        ? `Give each Slice a unique ID in ${roadmap}.`
        : `Fix the Depends column in ${roadmap} so every dependency exists and forms an acyclic DAG.`;
      add("error", err.code, roadmap, `${err.message}.`, fix);
    }
    const doneSlices = parsedRoadmap.milestones.flatMap((m) => m.slices).filter((s) => s.status === "done" && (s.reqs?.length ?? 0) > 0);
    if (isRepo && doneSlices.length) {
      const commitMap = collectSliceCommits(dir);
      const holdouts = readHoldoutMetadata(dir, forge.config);
      const loopMap = collectLoopSliceMap(dir);
      for (const s of doneSlices) {
        const key = s.id.toLowerCase();
        const commitInfo = commitMap.get(key) ?? null;
        if (!commitInfo?.commits?.length) continue;
        const loopSlice = loopMap.get(key) ?? null;
        if (!hasSliceEvidence({ sliceId: s.id, reqs: s.reqs, commitInfo, holdouts, loopSlice })) {
          add("warn", "req-done-untested", roadmap, `Slice ${s.id} (${s.reqs.join(", ")}) is marked done with ${commitInfo.commits.length} commit(s) but has no test file changes, passed holdout scenario, or passing loop run.`, `Add tests covering ${s.id} (${s.reqs.join(", ")}), or verify with scripts/trace-matrix.mjs.`);
        }
      }
    }
  }

  const archDoc = exists(dir, docRoot, "architecture.md")
    ? `${docRoot}/architecture.md`
    : ["docs/architecture.md", ".claude/architecture.md"].find((f) => exists(dir, f)) ?? null;
  if (archDoc && !archErr && Array.isArray(forge.config.arch?.layers) && forge.config.arch.layers.length > 0) {
    const archBody = (text(archDoc) ?? "").replace(/<!--[\s\S]*?-->/g, "");
    const archIgnore = matcher(forge.config.arch.ignore ?? []);
    const layerPatterns = forge.config.arch.layers.flatMap((l) => [l.from, ...(l.forbid ?? []), ...(l.allow ?? [])]);
    const dirCounts = new Map();
    for (const f of files) {
      const m = f.match(/^(src|app|packages|lib)\/([^/]+)\/.*\.(ts|tsx|js|jsx|mjs|cjs|vue|php|java|kt|rs|go|py|cs|gd)$/i);
      if (!m || archIgnore(f)) continue;
      const relDir = `${m[1]}/${m[2]}`;
      dirCounts.set(relDir, (dirCounts.get(relDir) ?? 0) + 1);
    }
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    for (const [relDir, count] of [...dirCounts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (count < 2) continue;
      if (archIgnore(relDir) || archIgnore(`${relDir}/`)) continue;
      const [rootSeg, subSeg] = relDir.split("/");
      if (/^(?:__tests__|__mocks__|tests?|specs?)$/i.test(subSeg)) continue;
      const inLayers = layerPatterns.some((raw) => {
        const segs = String(raw).replace(/\\/g, "/").replace(/^\.?\//, "").split("/").filter(Boolean);
        return segs.length >= 2 && !/[*?]/.test(segs[0]) && !/[*?]/.test(segs[1]) && segs[0] === rootSeg && segs[1] === subSeg;
      });
      if (inLayers) continue;
      const mentioned = new RegExp(`(?:^|[^A-Za-z0-9_/-])${esc(relDir)}(?:/|[^A-Za-z0-9_-]|$)`, "i").test(archBody)
        || new RegExp(`\\b${esc(subSeg)}\\b`, "i").test(archBody);
      if (!mentioned) {
        add("warn", "arch-dir-undocumented", relDir, `Directory "${relDir}/" has ${count} source files but is not documented in ${archDoc} or named in arch.layers.`, `Document "${relDir}/" in ${archDoc}, add a specific layer rule in .claude/forge.json -> arch.layers, or exclude it in arch.ignore.`);
      }
    }
  }

  const indexFile = forge.mode === "personal"
    ? (exists(dir, "CLAUDE.local.md") ? "CLAUDE.local.md" : null)
    : (exists(dir, "AGENTS.md") ? "AGENTS.md" : exists(dir, "CLAUDE.md") ? "CLAUDE.md" : null);
  if (indexFile) {
    const indexBody = (text(indexFile) ?? "").replace(/<!--[\s\S]*?-->/g, "");
    for (const name of ["architecture.md", "design-system.md", "roadmap.md"]) {
      const rel = `${docRoot}/${name}`;
      if (exists(dir, rel) && !indexBody.includes(rel)) {
        add("warn", "factory-doc-unlinked", rel, `${rel} exists, but ${indexFile} does not link to it.`, `Add ${rel} to "Read when needed" in ${indexFile}.`);
      }
    }
  }

  const workDir = path.join(dir, docRoot, "work");
  for (const name of fs.existsSync(workDir) ? fs.readdirSync(workDir).filter((f) => f.endsWith(".md")) : []) {
    const rel = `${docRoot}/work/${name}`;
    const body = text(rel) ?? "";
    const sliceId = cleanId(
      body.match(/^Slice:\s*([`*]*[A-Za-z0-9._-]+[`*]*)/mi)?.[1]
      ?? body.match(/^#\s+(?:Slice\s+)?([`*]*[A-Za-z0-9._-]+[`*]*)/mi)?.[1],
    );
    if (/^Status:\s*done\b/mi.test(body) || isSliceDone(sliceId)) {
      add("warn", "work-file-stale", rel, "This work file belongs to completed work and can mislead later sessions.", "Move lasting decisions to architecture.md or project-brief.md. Then move it to the archive, with one line about its result.");
    }
  }

  if (forge.mode && exists(dir, ".claude/hooks/forge-status.mjs") && instructions.length && !instructions.some((f) => text(f)?.includes("forge-status"))) {
    add("warn", "status-not-named", instructions[0], "No instruction file names .claude/hooks/forge-status.mjs, so an agent does not learn what is open and who works on it.", "Add the section \"Start and stop\" from the AGENTS.md template of the plugin.");
  }

  const map = docsMap(dir, { files });
  const plans = map.docs.filter((d) => d.kind === "plan");
  const some = (list) => `${list.slice(0, 3).map((d) => `${d.file}${d.reason ? ` (${d.reason})` : ""}`).join("; ")}${list.length > 3 ? `; and ${list.length - 3} more` : ""}`;
  const folders = planFolders(map);
  if (folders.length > 1) add("warn", "plan-scattered", null, `${plans.length} plans lie in ${folders.length} folders: ${folders.slice(0, 5).join(", ")}${folders.length > 5 ? ", ..." : ""}. Nobody can tell which of them are open.`, `Keep open ones in ${map.places.work}/ and finished ones in ${map.places.archive}/. scripts/docs-map.mjs suggests which is which.`);
  const closed = plans.filter((d) => (d.status === "done" || d.status === "dropped") && d.openBoxes && !["done", "dropped"].includes(d.says));
  if (closed.length) add("warn", "plan-done-but-open", closed[0].file, `${closed.length} plan(s) look finished but have ${closed.reduce((n, d) => n + d.openBoxes, 0)} open boxes, which an agent takes for work to do: ${some(closed)}.`, `Ask the user, then move them to ${map.places.archive}/ with one line about the result.`);
  const unclear = plans.filter((d) => d.status === "unclear");
  if (unclear.length) add("warn", "plan-status-unknown", unclear[0].file, `${unclear.length} plan(s) do not say whether they are open: ${some(unclear)}.`, "Ask the user. Write a Status line, or move them to the archive.");
  const lost = map.entry.length ? map.docs.filter((d) => d.kind === "doc" && !d.reachable) : [];
  if (lost.length) add("warn", "doc-unreachable", lost[0].file, `${lost.length} document(s) that no entry file leads to, so agents and newcomers do not find them: ${some(lost)}.`, `Link them from AGENTS.md or from a document it links, or move them to ${map.places.archive}/.`);

  // What a document says to run or to read, and the project no longer has. The instruction files are checked for dead paths above.
  const told = map.docs.filter((d) => ["entry", "standard"].includes(d.kind) || (d.kind === "doc" && d.reachable)).filter((d) => !/(^|\/)(changelog|history)\b/i.test(d.file) && !COPIED.test(d.file));
  const broken = [];
  for (const d of told) {
    const body = text(d.file) ?? "";
    const gone = deadCommands(dir, body, files);
    const instruction = instructions.includes(d.file);
    if (gone.length) add(instruction ? "error" : "warn", "dead-command", d.file, `Says to run what cannot work any more: ${gone.slice(0, 3).map((c) => `"${c.command}" (${c.reason})`).join("; ")}${gone.length > 3 ? `; and ${gone.length - 3} more` : ""}.`, "Name the command that replaced it, or delete the line.");
    if (instruction) continue;
    // "/guides/x/" is an address of a website that is built from these files.
    const links = deadReferences(dir, d.file, body, files).filter((r) => r.sure && !/^\/|^(?!file:)[a-z][\w+.-]*:/i.test(r.ref)).map((r) => r.ref);
    if (links.length) broken.push({ file: d.file, links });
  }
  if (broken.length) {
    const own = broken.filter((b) => b.links.some((l) => /^file:/i.test(l))).length;
    add("warn", "doc-dead-link", broken[0].file, `${broken.reduce((n, b) => n + b.links.length, 0)} links in ${broken.length} document(s) lead nowhere${own ? `, in ${own} of them to the disk of one person (file:///...)` : ""}: ${broken.slice(0, 4).map((b) => `${b.file} -> ${b.links[0]}`).join("; ")}${broken.length > 4 ? "; ..." : ""}.`, "Use paths relative to the document, or take the link out.");
  }

  if (forge.config.baseline?.level && !levelErr) {
    const gaps = missingPoints(baseline(dir, { files, map }), forge.config.baseline);
    if (gaps.length) add("warn", "baseline-missing", null, `A project of the level "${forge.config.baseline.level}" has what is missing here: ${gaps.map((p) => `${p.id} (${p.seen})`).join("; ")}.`, 'Propose it to the owner, one at a time. What they do not want: apply.mjs --decline "<point>=<reason>".');
  }

  const { servers: mcp, source: mcpSource } = activeMcpServers(dir, [
    [".claude/settings.local.json", settings[".claude/settings.local.json"]],
    [".claude/settings.json", settings[".claude/settings.json"]],
  ]);
  const cliDupes = mcp.filter((name) => LOCAL_CLI_MCP.test(name));
  if (mcp.length >= MCP_BLOAT_COUNT || cliDupes.length) {
    const reasons = [
      ...(mcp.length >= MCP_BLOAT_COUNT ? [`${mcp.length} MCP servers enabled (high upfront schema token tax)`] : []),
      ...(cliDupes.length ? [`MCP server(s) duplicating local CLI tools: ${cliDupes.join(", ")}`] : []),
    ];
    add("warn", "mcp-bloat", mcpSource, `${reasons.join("; ")}.`, "Prefer CLI tools in the local inner loop and disable unused MCP servers for this project.");
  }

  const rulesDir = path.join(dir, ".claude/rules");
  if (fs.existsSync(rulesDir) && fs.statSync(rulesDir).isDirectory()) {
    const unscoped = [];
    let unscopedTokens = 0;
    const walkRules = (sub) => {
      for (const e of fs.readdirSync(path.join(rulesDir, sub), { withFileTypes: true })) {
        const relSub = sub ? `${sub}/${e.name}` : e.name;
        if (e.isDirectory()) walkRules(relSub);
        else if (e.isFile() && e.name.endsWith(".md")) {
          const rel = `.claude/rules/${relSub}`;
          const body = (text(rel) ?? "").replace(/^\uFEFF/, "");
          const front = body.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
          if (!/^paths\s*:/m.test(front)) {
            const tok = Math.ceil(Buffer.byteLength(body, "utf8") / 4);
            unscopedTokens += tok;
            unscoped.push({ rel, tok });
          }
        }
      }
    };
    walkRules("");
    if (unscopedTokens > UNSCOPED_RULES_TOKEN_LIMIT) {
      const biggest = unscoped.sort((a, b) => b.tok - a.tok).slice(0, 3).map((x) => `${x.rel} (~${x.tok} tok)`).join(", ");
      add("warn", "unscoped-rules-bloat", ".claude/rules", `Unscoped rule files without paths: load in every session (~${unscopedTokens} tokens: ${biggest}).`, "Add paths: frontmatter to scope rules to specific folders or move detail to docs/.");
    }
  }

  return {
    mode: forge.mode, brief, briefConfirmed: brief ? /^Status:\s*confirmed/m.test(text(brief)) : false, instructions, check: check?.command ?? null,
    errors: findings.filter((f) => f.level === "error").length, warnings: findings.filter((f) => f.level === "warn").length, findings
  };
}

/** Validates optional forge.json -> arch fitness configuration. */
function validateArch(arch) {
  if (arch === undefined || arch === null || arch === false) return null;
  if (typeof arch !== "object" || Array.isArray(arch)) return "arch must be an object or false";
  if (arch.maxFileLines !== undefined && (!Number.isInteger(arch.maxFileLines) || arch.maxFileLines < 1)) return "maxFileLines must be a positive integer";
  if (arch.noCycles !== undefined && typeof arch.noCycles !== "boolean") return "noCycles must be a boolean";
  if (arch.ignore !== undefined && (!Array.isArray(arch.ignore) || arch.ignore.some((p) => typeof p !== "string" || !p.trim()))) return "ignore must be an array of non-empty glob strings";
  if (arch.layers !== undefined) {
    if (!Array.isArray(arch.layers)) return "layers must be an array";
    for (const [i, l] of arch.layers.entries()) {
      if (!l || typeof l !== "object" || typeof l.from !== "string" || !l.from.trim() || !Array.isArray(l.forbid) || !l.forbid.length || l.forbid.some((p) => typeof p !== "string" || !p.trim())) {
        return `layers[${i}] must have non-empty string "from" and non-empty string[] "forbid"`;
      }
      if (l.allow !== undefined && (!Array.isArray(l.allow) || l.allow.some((p) => typeof p !== "string" || !p.trim()))) return `layers[${i}].allow must be non-empty string[]`;
    }
  }
  return null;
}

/** Validates optional forge.json -> guard configuration. */
function validateGuard(guard) {
  if (guard === undefined || guard === null || guard === false || guard === true) return null;
  if (typeof guard !== "object" || Array.isArray(guard)) return "guard must be an object or boolean";
  for (const key of ["secrets", "exfiltration"]) {
    if (guard[key] !== undefined && typeof guard[key] !== "boolean") return `guard.${key} must be a boolean`;
  }
  if (guard.allowPaths !== undefined && (!Array.isArray(guard.allowPaths) || guard.allowPaths.some((p) => typeof p !== "string" || !p.trim()))) {
    return "guard.allowPaths must be an array of non-empty glob strings";
  }
  return null;
}

/** Validates optional forge.json -> testIntegrity configuration. */
function validateTestIntegrity(cfg) {
  if (cfg === undefined || cfg === null || cfg === false) return null;
  if (typeof cfg !== "object" || Array.isArray(cfg)) return "testIntegrity must be an object or false";
  for (const key of ["forbidWeakening", "forbidSuppressions", "mutate"]) {
    if (cfg[key] !== undefined && typeof cfg[key] !== "boolean") return `testIntegrity.${key} must be a boolean`;
  }
  if (cfg.maxMutants !== undefined && (!Number.isInteger(cfg.maxMutants) || cfg.maxMutants < 1 || cfg.maxMutants > 20)) {
    return "testIntegrity.maxMutants must be an integer between 1 and 20";
  }
  if (cfg.minKillRate !== undefined && (typeof cfg.minKillRate !== "number" || !Number.isFinite(cfg.minKillRate) || cfg.minKillRate < 0 || cfg.minKillRate > 1)) {
    return "testIntegrity.minKillRate must be a number between 0 and 1";
  }
  if (cfg.ignore !== undefined && (!Array.isArray(cfg.ignore) || cfg.ignore.some((p) => typeof p !== "string" || !p.trim()))) {
    return "testIntegrity.ignore must be an array of non-empty glob strings";
  }
  return null;
}

/** Validates optional forge.json -> ui craft configuration. */
function validateUi(ui) {
  if (ui === undefined || ui === null || ui === false) return null;
  if (typeof ui !== "object" || Array.isArray(ui)) return "ui must be an object or false";
  for (const key of ["include", "ignore", "tokenFiles"]) {
    if (ui[key] !== undefined && (!Array.isArray(ui[key]) || ui[key].some((p) => typeof p !== "string" || !p.trim()))) {
      return `ui.${key} must be an array of non-empty glob strings`;
    }
  }
  for (const key of ["forbidRawColors", "forbidAiSlop", "requireA11y", "requireReducedMotion"]) {
    if (ui[key] !== undefined && typeof ui[key] !== "boolean") return `ui.${key} must be a boolean`;
  }
  for (const key of ["pages", "command"]) if (ui[key] !== undefined && (typeof ui[key] !== "string" || !ui[key].trim())) return `ui.${key} must be a non-empty string`;
  if (ui.windows !== undefined && (typeof ui.windows !== "string" || !ui.windows.trim())) return "ui.windows must be a non-empty string";
  if (ui.timeoutSeconds !== undefined && (!Number.isInteger(ui.timeoutSeconds) || ui.timeoutSeconds < 5 || ui.timeoutSeconds > 3600)) {
    return "ui.timeoutSeconds must be an integer between 5 and 3600";
  }
  return null;
}

/** Active MCP server names across project and user settings. Returns names only, never credentials or env values. */
function activeMcpServers(dir, projectSettingPairs) {
  const disabled = new Set(projectSettingPairs.flatMap(([, s]) => s?.disabledMcpjsonServers ?? []));
  const names = new Set();
  let source = null;
  const addFrom = (obj, label) => {
    if (!obj || typeof obj !== "object") return;
    const keys = Object.keys(obj.mcpServers ?? {}).filter((k) => !disabled.has(k));
    if (keys.length && !source) source = label;
    for (const key of keys) names.add(key);
  };
  try { addFrom(readJson(path.join(dir, ".mcp.json")), ".mcp.json"); } catch { /* bad json reported separately if needed */ }
  const cfgDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
  try { addFrom(readJson(path.join(cfgDir, "settings.json")), "~/.claude/settings.json"); } catch { /* ignore */ }
  const claudeJsonPath = process.env.CLAUDE_CONFIG_DIR
    ? path.join(process.env.CLAUDE_CONFIG_DIR, ".claude.json")
    : path.join(os.homedir(), ".claude.json");
  try {
    const cj = readJson(claudeJsonPath);
    addFrom(cj, "~/.claude.json");
    const abs = path.resolve(dir);
    const proj = cj?.projects?.[abs] ?? cj?.projects?.[posix(abs)];
    addFrom(proj, "~/.claude.json");
  } catch { /* ignore */ }
  for (const [label, s] of projectSettingPairs) if (s) addFrom(s, label);
  return { servers: [...names], source: source ?? ".claude/settings.json" };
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
    if (rel.startsWith("..")) return !path.relative(dir, path.resolve(base, clean)).startsWith("..") && git(dir, "check-ignore", "-q", "--", path.resolve(base, clean)) === null;
    if (files.some((f) => f.endsWith(`/${rel}`) || f.includes(`/${rel}/`))) return false;
    return git(dir, "check-ignore", "-q", "--", rel) === null;
  });
}

if (process.argv[1]?.endsWith("audit.mjs")) main(() => {
  const { values, positionals } = parseArgs({ options: { dir: { type: "string" } }, allowPositionals: true });
  const result = audit(path.resolve(values.dir ?? positionals[0] ?? "."));
  print(result);
  process.exitCode = result.errors ? 2 : 0;
});
