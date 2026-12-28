// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Captures mechanical working-tree state on PreCompact (non-blocking, exit 0) and prints combined
// handoff status on --status (usable from Claude Code, Codex, Antigravity, or a terminal).
import fs from "node:fs";
import path from "node:path";
import { fingerprint, git, locate, projectRoot, readConfig, readInput, snapshotStore, stateStore } from "./forge-common.mjs";

const parseField = (text, name) => text.match(new RegExp(`^${name}:\\s*(.+)$`, "mi"))?.[1]?.trim() ?? null;

function parseSection(text, heading) {
  const m = text.match(new RegExp(`^##\\s+${heading}\\s*\\r?\\n([\\s\\S]*?)(?=^##\\s|$)`, "mi"));
  if (!m) return [];
  return m[1].split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^<!--/.test(l)).slice(0, 6);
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
    if (xy[0] === "R" || xy[0] === "C") i++; // skip original path record
    if (!file || file === ".claude/HANDOFF.md" || file.endsWith("/.claude/HANDOFF.md")) continue;
    entries.push({ xy, file });
  }
  return entries;
}

function collect(root, place) {
  const handoffPath = path.join(root, ".claude", "HANDOFF.md");
  let handoffText = null;
  let handoffMtime = null;
  try {
    handoffText = fs.readFileSync(handoffPath, "utf8");
    handoffMtime = fs.statSync(handoffPath).mtimeMs;
  } catch { /* no handoff file yet */ }

  const branch = place ? (git(root, ["branch", "--show-current"]) ?? "").trim() || null : null;
  const head = place ? (git(root, ["log", "-1", "--oneline"]) ?? "").trim() || null : null;
  const headTimeSec = place ? Number((git(root, ["log", "-1", "--format=%ct"]) ?? "").trim() || 0) : 0;
  const entries = place ? porcelainEntries(root) : [];
  const dirty = entries.slice(0, 20).map((e) => `${e.xy} ${e.file}`);
  const diffStat = place ? (git(root, ["diff", "--stat", "--", "."]) ?? "").trim() || null : null;

  const state = handoffText ? (parseField(handoffText, "State") ?? "active") : "none";
  const activeState = state.toLowerCase() !== "idle" && state.toLowerCase() !== "none";

  const changedSinceHandoff = [];
  let newerCommit = false;
  if (activeState && handoffMtime !== null && place) {
    if (headTimeSec > 0 && headTimeSec * 1000 > handoffMtime + 1000) newerCommit = true;
    for (const { xy, file } of entries) {
      const full = path.resolve(place.top, file);
      try {
        if (fs.statSync(full).mtimeMs > handoffMtime) changedSinceHandoff.push(file);
      } catch {
        // Deleted file: treat as changed since handoff only if its parent directory changed after handoff.
        if (xy.includes("D")) {
          try { if (fs.statSync(path.dirname(full)).mtimeMs > handoffMtime) changedSinceHandoff.push(file); } catch { /* ignore */ }
        }
      }
    }
  }

  const config = readConfig(root);
  const checkState = stateStore(root, place).read();
  const fp = fingerprint(root, place, config.check?.ignore);
  let check = "unknown";
  if (!fp.error) {
    if (checkState.passed?.includes(fp.id)) check = "pass";
    else if (checkState.failing && (checkState.failing.before === fp.id || checkState.failing.after === fp.id)) check = "fail";
    else if (checkState.passed?.length || checkState.failing) check = "unchecked";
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

try {
  const isPrecompact = process.argv.includes("--precompact");
  const isStatus = process.argv.includes("--status");
  // Avoid blocking on non-TTY stdin pipes when invoked for --status from other tools (Codex/Antigravity).
  const input = isPrecompact ? readInput() : {};
  const root = projectRoot(input.cwd);
  const place = locate(root);
  const data = collect(root, place);

  if (isPrecompact) {
    snapshotStore(root, place).write({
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
