// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Captures mechanical working-tree state on PreCompact (non-blocking, exit 0) and prints combined
// handoff status on --status (usable from Claude Code, Codex, Antigravity, or a terminal).
// With --from <draft.md> [--dir <project>] it puts a draft in place of .claude/HANDOFF.md and removes the draft. Claude Code
// asks before it writes below .claude/, and a headless session cannot answer, so the handoff stayed out of date.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as common from "./forge-common.mjs";

const { fingerprint, git, locate, projectRoot, readConfig, readInput, stateStore } = common;

/** Compatible with v0.3 forge-common.mjs where snapshotStore is not exported. */
function getSnapshotStore(root, place) {
  if (typeof common.snapshotStore === "function") return common.snapshotStore(root, place);
  const key = crypto.createHash("sha1").update(place ? path.relative(place.top, root) : root).digest("hex").slice(0, 12);
  const dir = place ? path.join(place.gitDir, "forge") : path.join(os.tmpdir(), `forge-${os.userInfo().username}`);
  const file = path.join(dir, `${key}.handoff.json`);
  return {
    write(value) {
      const temp = `${file}.${process.pid}`;
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(temp, JSON.stringify(value));
      fs.renameSync(temp, file);
    },
  };
}

const parseField = (text, name) => text.match(new RegExp(`^${name}:\\s*(.+)$`, "mi"))?.[1]?.trim() ?? null;

function parseSection(text, heading) {
  const m = text.match(new RegExp(`^##\\s+${heading}\\s*\\r?\\n([\\s\\S]*?)(?=^##\\s|$)`, "mi"));
  if (!m) return [];
  return m[1].replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 6);
}

/** Parses `git status --porcelain=v1 -z -uall -- .` into raw unquoted UTF-8 entries. */
function porcelainEntries(root) {
  const raw = git(root, ["status", "--porcelain=v1", "-z", "-uall", "--", "."]);
  if (!raw) return [];
  const entries = [];
  const parts = raw.split("\0");
  for (let i = 0; i < parts.length; i++) {
    const rec = parts[i];
    if (!rec || rec.length < 4) continue;
    const xy = rec.slice(0, 2);
    const file = rec.slice(3);
    if (xy.includes("R") || xy.includes("C")) i++;
    if (!file || file === ".claude/HANDOFF.md" || file.endsWith("/.claude/HANDOFF.md")) continue;
    entries.push({ xy, file });
  }
  return entries;
}

function inferStatusRoot() {
  if (process.env.CLAUDE_PROJECT_DIR) return projectRoot(process.cwd());
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  if (path.basename(scriptDir) === "hooks" && path.basename(path.dirname(scriptDir)) === ".claude") {
    return path.resolve(scriptDir, "../..");
  }
  return projectRoot(process.cwd());
}

function collect(root, place) {
  const handoffPath = path.join(root, ".claude", "HANDOFF.md");
  let handoffText = null;
  let handoffMtime = null;
  try {
    handoffText = fs.readFileSync(handoffPath, "utf8");
    handoffMtime = fs.statSync(handoffPath).mtimeMs;
  } catch { /* no handoff file yet */ }

  const head = place ? (git(root, ["log", "-1", "--oneline", "--", "."])?.trim() || git(root, ["log", "-1", "--oneline"])?.trim() || null) : null;
  const rawBranch = place ? (git(root, ["branch", "--show-current"]) ?? "").trim() : "";
  const branch = place ? (rawBranch || (head ? "detached" : "unborn")) : null;
  const headTimeSec = place ? Number((git(root, ["log", "-1", "--format=%ct", "--", "."]) ?? "").trim() || 0) : 0;
  const entries = place ? porcelainEntries(root) : [];
  const dirty = entries.slice(0, 20).map((e) => `${e.xy} ${e.file}`);
  const diffStat = place ? (git(root, ["diff", "--stat", "--", "."]) ?? "").trim() || null : null;

  const rawState = handoffText ? (parseField(handoffText, "State") ?? "active") : "none";
  const state = /\[FILL:/i.test(rawState) ? "none" : rawState;
  const firstToken = state.split(/\s+/)[0].toLowerCase();
  const activeState = firstToken !== "idle" && firstToken !== "none";

  const changedSinceHandoff = [];
  let newerCommit = false;
  if (activeState && handoffMtime !== null && place) {
    if (headTimeSec > 0 && headTimeSec * 1000 > handoffMtime + 1000) newerCommit = true;
    for (const { xy, file } of entries) {
      const full = path.resolve(place.top, file);
      try {
        if (fs.lstatSync(full).mtimeMs > handoffMtime) changedSinceHandoff.push(file);
      } catch {
        if (xy.includes("D")) {
          try { if (fs.lstatSync(path.dirname(full)).mtimeMs > handoffMtime) changedSinceHandoff.push(file); } catch { /* ignore */ }
        }
      }
    }
  }

  const config = readConfig(root);
  let check = "unknown";
  if (config.check === false) {
    check = "disabled";
  } else if (!config.check?.command) {
    check = "none";
  } else {
    const checkState = stateStore(root, place).read();
    const fp = fingerprint(root, place, config.check.ignore);
    if (!fp.error) {
      if (checkState.passed?.includes(fp.id)) check = "pass";
      else if (checkState.failing && (checkState.failing.before === fp.id || checkState.failing.after === fp.id)) check = "fail";
      else if (checkState.passed?.length || checkState.failing) check = "unchecked";
    }
  }

  return {
    updated: new Date().toISOString(),
    handoffMtime,
    state,
    milestone: handoffText ? parseField(handoffText, "Milestone") : null,
    slice: handoffText ? parseField(handoffText, "Slice") : null,
    requirements: handoffText ? parseField(handoffText, "Requirements") : null,
    nextStep: handoffText ? parseSection(handoffText, "Exact Next Step") : [],
    deadEnds: handoffText ? parseSection(handoffText, "Dead Ends Tried") : [],
    blockers: handoffText ? parseSection(handoffText, "Open PO Questions / Blockers") : [],
    branch,
    head,
    dirty,
    diffStat,
    newerCommit,
    stale: activeState && (changedSinceHandoff.length > 0 || newerCommit),
    changedSinceHandoff: changedSinceHandoff.slice(0, 20),
    check,
  };
}

const MAX_LINES = 80;

/** Writes that one file and nothing else. */
function writeFrom(dir, from) {
  if (!from) throw new Error("--from <draft.md> is required");
  const draft = path.resolve(dir, from);
  const target = path.join(dir, ".claude", "HANDOFF.md");
  if (path.relative(draft, target) === "") throw new Error("--from is the handoff itself. Write the draft to another file");
  if (!fs.existsSync(draft)) throw new Error(`there is no draft at ${draft}`);
  const text = fs.readFileSync(draft, "utf8");
  if (git(path.dirname(draft), ["ls-files", "--error-unmatch", "--", path.basename(draft)]) !== null) throw new Error(`${from} is a file of the project, not a draft. The draft is removed, so write a new file`);
  if (!/^State:\s*(active|blocked|milestone_demo|idle)\b/m.test(text)) throw new Error("the draft needs a line State: active, blocked, milestone_demo or idle");
  if (text.includes("[FILL:")) throw new Error("the draft still has a [FILL: ...] placeholder");
  const lines = text.trimEnd().split("\n").length;
  if (lines > MAX_LINES) throw new Error(`the draft has ${lines} lines, and the limit is ${MAX_LINES}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  fs.rmSync(draft);
  process.stdout.write(`Wrote ${target}\n`);
}

const option = (name) => { const i = process.argv.indexOf(name); return i === -1 ? undefined : process.argv[i + 1]; };
if (process.argv.includes("--from")) {
  try {
    writeFrom(path.resolve(option("--dir") ?? "."), option("--from"));
    process.exit(0);
  } catch (e) {
    process.stderr.write(`bieber-forge: ${e.message}\n`);
    process.exit(1);
  }
}

try {
  const isPrecompact = process.argv.includes("--precompact");
  const isStatus = process.argv.includes("--status");
  if (!isPrecompact && !isStatus) process.exit(0);

  // Avoid blocking on non-TTY stdin pipes when invoked for --status from Codex/Antigravity/terminal.
  const input = isPrecompact ? readInput() : {};
  const root = isPrecompact ? projectRoot(input.cwd) : inferStatusRoot();
  const place = locate(root);
  const data = collect(root, place);

  if (isPrecompact) {
    getSnapshotStore(root, place).write({
      updated: data.updated,
      handoffMtime: data.handoffMtime,
      branch: data.branch,
      head: data.head,
      dirty: data.dirty,
      diffStat: data.diffStat,
      newerCommit: data.newerCommit,
      stale: data.stale,
      changedSinceHandoff: data.changedSinceHandoff,
      check: data.check,
    });
  } else if (isStatus) {
    if (process.argv.includes("--json")) {
      process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
    } else {
      const staleDetail = data.changedSinceHandoff.length
        ? data.changedSinceHandoff.join(", ")
        : data.newerCommit ? `newer commit ${data.head ?? ""}`.trim() : "";
      const lines = [
        `State: ${data.state}`,
        ...(data.milestone ? [`Milestone: ${data.milestone}`] : []),
        ...(data.slice ? [`Slice: ${data.slice}`] : []),
        ...(data.requirements ? [`Requirements: ${data.requirements}`] : []),
        `Git: ${data.branch ?? "no-git"}${data.head ? ` (${data.head})` : ""}, ${data.dirty.length} dirty`,
        `Check: ${data.check}`,
        ...(data.stale ? [`[STALE HANDOFF] Modified since handoff: ${staleDetail}`] : []),
        ...(data.nextStep.length ? ["Exact Next Step:", ...data.nextStep] : []),
      ];
      process.stdout.write(`${lines.join("\n")}\n`);
    }
  }
} catch { /* never disturb compaction or status */ }
process.exit(0);
