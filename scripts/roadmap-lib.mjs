// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Deterministic parser and updater for docs/roadmap.md (or .claude/roadmap.md). Zero dependencies.
import fs from "node:fs";

const stripMd = (cell) => cell.trim().replace(/^[`*\s]+|[`*\s]+$/g, "");
const normStatus = (raw) => stripMd(raw).toLowerCase().replace(/[\s-]+/g, "_");
const EMPTY_TOKEN = /^(?:|-|—|–|none|n\/a|null)$/i;

function parseListCell(raw) {
  const clean = stripMd(raw);
  if (EMPTY_TOKEN.test(clean)) return [];
  return clean
    .split(",")
    .map((x) => stripMd(x))
    .filter((x) => x && !EMPTY_TOKEN.test(x));
}

function splitTopLevelCommas(raw) {
  const parts = [];
  let cur = "";
  let depth = 0;
  for (const ch of raw) {
    if (ch === "{") depth++;
    else if (ch === "}" && depth > 0) depth--;
    if (ch === "," && depth === 0) { parts.push(cur); cur = ""; }
    else cur += ch;
  }
  parts.push(cur);
  return parts;
}

function parsePathsCell(raw) {
  const stripTick = (s) => s.trim().replace(/^`+|`+$/g, "").trim();
  const clean = stripTick(raw);
  if (EMPTY_TOKEN.test(clean)) return [];
  return splitTopLevelCommas(clean)
    .map((x) => stripTick(x).replace(/\\/g, "/"))
    .filter((x) => x && !EMPTY_TOKEN.test(x));
}

// "REQ-01 to REQ-06", "REQ-01..06" and "REQ-01-06" name every requirement in between, not only the two ends.
const REQ_RANGE = /\bREQ-(\d+)\s*(?:\.{2,3}|…|–|—|-|to\b|through\b|đến|tới)\s*(?:REQ-)?(\d+)\b/gi;

function parseReqs(cell) {
  const expanded = cell.replace(REQ_RANGE, (all, first, last) => {
    const from = Number(first);
    const count = Number(last) - from + 1;
    if (count < 2 || count > 100) return all;
    return Array.from({ length: count }, (_, i) => `REQ-${String(from + i).padStart(first.length, "0")}`).join(", ");
  });
  return [...new Set(expanded.match(/\bREQ-\d+\b/g) ?? [])];
}

/** Parses a Bieber Forge roadmap Markdown document into structured Milestones and Slices. */
export function parseRoadmap(markdown) {
  const clean = (markdown ?? "").replace(/^\uFEFF/, "").replace(/<!--[\s\S]*?-->/g, "");
  const statusMatch = stripMd(clean.match(/^Status:\s*(\S+)/mi)?.[1] ?? "").toLowerCase();
  const status = statusMatch === "approved" || statusMatch === "draft" ? statusMatch : "unknown";

  const hasMilestonesSection = /^##\s+Milestones\b/mi.test(clean);
  let inMilestones = !hasMilestonesSection;
  const milestones = [];
  let current = null;
  let headers = null;

  for (const rawLine of clean.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^#{1,2}\s/.test(line)) {
      inMilestones = !hasMilestonesSection || /^##\s+Milestones\b/i.test(line);
      current = null;
      headers = null;
      continue;
    }
    const heading = inMilestones ? line.match(/^###\s+([A-Za-z0-9._-]+)\s*(?:[—–:-]\s*(.*))?$/) : null;
    if (heading) {
      current = { id: heading[1], title: (heading[2] ?? "").trim(), slices: [] };
      milestones.push(current);
      headers = null;
      continue;
    }
    if (!current || !line.startsWith("|")) {
      headers = null;
      continue;
    }
    const cells = line.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (!headers) {
      const parsed = cells.map((c) => stripMd(c).toLowerCase());
      const hasSlice = parsed.some((h) => h === "slice" || h === "slice id");
      const hasStatus = parsed.some((h) => h === "status");
      headers = hasSlice && hasStatus ? parsed : "ignore";
      continue;
    }
    if (headers === "ignore") continue;
    const colExact = (names) => {
      const idx = headers.findIndex((h) => names.includes(h));
      return idx === -1 ? "" : (cells[idx] ?? "");
    };
    const colIncludes = (name) => {
      const idx = headers.findIndex((h) => h.includes(name));
      return idx === -1 ? "" : (cells[idx] ?? "");
    };
    const id = stripMd(colExact(["slice", "slice id"]));
    if (!id) continue;
    const reqCell = colIncludes("requirement") || colExact(["req", "reqs"]);
    const reqs = parseReqs(reqCell);
    const depends = parseListCell(colExact(["depends", "depends on", "dependencies"]));
    const paths = parsePathsCell(colExact(["paths", "path leases", "files", "scope"]));
    current.slices.push({
      id,
      goal: colIncludes("goal"),
      reqs,
      depends,
      paths,
      risk: stripMd(colIncludes("risk")).toLowerCase() || "medium",
      status: normStatus(colExact(["status"])) || "todo",
      demoCriteria: colIncludes("demo"),
    });
  }
  return { status, milestones };
}

/** Checks whether all declared dependencies of a slice are marked `done` across the roadmap. */
export function depsSatisfied(slice, doneIds) {
  return (slice.depends ?? []).every((dep) => doneIds.has(dep.toLowerCase()));
}

/** Picks the next runnable slice (in_progress before todo, respecting Depends) in the target milestone (or first unfinished milestone). */
export function nextSlice(roadmap, milestoneId = null) {
  const doneIds = new Set(
    roadmap.milestones.flatMap((m) => m.slices.filter((s) => s.status === "done").map((s) => s.id.toLowerCase())),
  );
  const list = milestoneId
    ? roadmap.milestones.filter((m) => m.id.toLowerCase() === milestoneId.toLowerCase())
    : roadmap.milestones;
  const target = milestoneId
    ? list[0]
    : list.find((m) => m.slices.some((s) => s.status !== "done"));
  if (!target) return null;
  const inProgress = target.slices.find((s) => s.status === "in_progress" && depsSatisfied(s, doneIds));
  if (inProgress) return { milestone: target, slice: inProgress };
  const todo = target.slices.find((s) => s.status === "todo" && depsSatisfied(s, doneIds));
  if (todo) return { milestone: target, slice: todo };
  return null;
}

/** Deterministically updates the Status column of a single slice row in roadmap.md while preserving comments and EOLs. */
export function markSliceStatus(roadmapPath, sliceId, newStatus) {
  if (!fs.existsSync(roadmapPath)) return false;
  const text = fs.readFileSync(roadmapPath, "utf8");
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  let inComment = false;
  let statusIdx = -1;
  let sliceIdx = -1;
  let ignoreTable = false;
  let changed = false;

  const lines = text.split(/\r?\n/).map((line) => {
    if (inComment) {
      if (line.includes("-->")) inComment = false;
      return line;
    }
    if (/^\s*<!--/.test(line)) {
      if (!line.includes("-->")) inComment = true;
      return line;
    }
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) {
      statusIdx = -1;
      sliceIdx = -1;
      ignoreTable = false;
      return line;
    }
    const hasTrailing = trimmed.endsWith("|");
    const rawCells = trimmed.slice(1, hasTrailing ? -1 : undefined).split("|");
    if (rawCells.every((c) => /^\s*:?-+:?\s*$/.test(c))) return line;
    if (statusIdx === -1 && !ignoreTable) {
      const headers = rawCells.map((c) => stripMd(c).toLowerCase());
      sliceIdx = headers.findIndex((h) => h === "slice" || h === "slice id");
      statusIdx = headers.findIndex((h) => h === "status");
      if (sliceIdx === -1 || statusIdx === -1) ignoreTable = true;
      return line;
    }
    if (ignoreTable) return line;
    if (sliceIdx >= 0 && statusIdx >= 0 && rawCells.length > Math.max(sliceIdx, statusIdx)) {
      if (stripMd(rawCells[sliceIdx]).toLowerCase() === sliceId.toLowerCase()) {
        if (normStatus(rawCells[statusIdx]) !== normStatus(newStatus)) {
          rawCells[statusIdx] = ` ${newStatus} `;
          changed = true;
          return `|${rawCells.join("|")}${hasTrailing ? "|" : ""}`;
        }
      }
    }
    return line;
  });
  if (changed) fs.writeFileSync(roadmapPath, lines.join(eol));
  return changed;
}
