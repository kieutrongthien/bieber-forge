// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Captures mechanical working-tree state on PreCompact (non-blocking, exit 0) and prints combined
// handoff status on --status (usable from Claude Code, Codex, Antigravity, or a terminal).
import fs from "node:fs";
import path from "node:path";
import { git, locate, projectRoot, readInput, snapshotStore, stateStore } from "./forge-common.mjs";

const parseField = (text, name) => text.match(new RegExp(`^${name}:\\s*(.+)$`, "mi"))?.[1]?.trim() ?? null;

function parseSection(text, heading) {
  const m = text.match(new RegExp(`^##\\s+${heading}\\s*\\r?\\n([\\s\\S]*?)(?=^##\\s|$)`, "mi"));
  if (!m) return [];
  return m[1].split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^<!--/.test(l)).slice(0, 6);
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
  const porcelain = place ? (git(root, ["status", "--porcelain", "--", "."]) ?? "").split(/\r?\n/).filter(Boolean) : [];
  const dirty = porcelain.slice(0, 20);
  const diffStat = place ? (git(root, ["diff", "--stat", "--", "."]) ?? "").trim() || null : null;

  const changedSinceHandoff = [];
  if (handoffMtime !== null && place) {
    for (const line of porcelain) {
      let rel = line.slice(3).trim();
      if (rel.includes(" -> ")) rel = rel.split(" -> ").at(-1);
      rel = rel.replace(/^"|"$/g, "");
      if (!rel || rel.endsWith(".claude/HANDOFF.md") || rel === ".claude/HANDOFF.md") continue;
      const full = path.resolve(place.top, rel);
      try {
        if (fs.statSync(full).mtimeMs > handoffMtime) changedSinceHandoff.push(rel);
      } catch { changedSinceHandoff.push(rel); }
    }
  }

  const checkState = stateStore(root, place).read();
  const check = checkState.failing ? "fail" : checkState.passed?.length ? "pass" : "unknown";
  const state = handoffText ? (parseField(handoffText, "State") ?? "active") : "none";

  return {
    updated: new Date().toISOString(),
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
    stale: changedSinceHandoff.length > 0,
    changedSinceHandoff: changedSinceHandoff.slice(0, 20),
    check,
  };
}

try {
  const input = readInput();
  const root = projectRoot(input.cwd);
  const place = locate(root);
  const data = collect(root, place);

  if (process.argv.includes("--precompact")) {
    snapshotStore(root, place).write({
      updated: data.updated,
      branch: data.branch,
      head: data.head,
      dirty: data.dirty,
      diffStat: data.diffStat,
      stale: data.stale,
      changedSinceHandoff: data.changedSinceHandoff,
      check: data.check,
    });
  } else if (process.argv.includes("--status")) {
    if (process.argv.includes("--json")) {
      process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
    } else {
      const lines = [
        `State: ${data.state}`,
        ...(data.milestone ? [`Milestone: ${data.milestone}`] : []),
        ...(data.slice ? [`Slice: ${data.slice}`] : []),
        ...(data.requirements ? [`Requirements: ${data.requirements}`] : []),
        `Git: ${data.branch ?? "no-git"}${data.head ? ` (${data.head})` : ""}, ${data.dirty.length} dirty`,
        `Check: ${data.check}`,
        ...(data.stale ? [`[STALE HANDOFF] Modified since handoff: ${data.changedSinceHandoff.join(", ")}`] : []),
        ...(data.nextStep.length ? ["Exact Next Step:", ...data.nextStep] : []),
      ];
      process.stdout.write(`${lines.join("\n")}\n`);
    }
  }
} catch { /* never disturb compaction or status */ }
process.exit(0);
