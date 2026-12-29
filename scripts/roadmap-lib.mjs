// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Deterministic parser for docs/roadmap.md (or .claude/roadmap.md). Zero dependencies.
const stripMd = (cell) => cell.trim().replace(/^[`*\s]+|[`*\s]+$/g, "");
const normStatus = (raw) => stripMd(raw).toLowerCase().replace(/[\s-]+/g, "_");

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
    const reqs = [...new Set(colIncludes("requirement").match(/\bREQ-\d+\b/g) ?? [])];
    current.slices.push({
      id,
      goal: colIncludes("goal"),
      reqs,
      risk: stripMd(colIncludes("risk")).toLowerCase() || "medium",
      status: normStatus(colExact(["status"])) || "todo",
      demoCriteria: colIncludes("demo"),
    });
  }
  return { status, milestones };
}

/** Picks the next unfinished slice (in_progress before todo) in the target milestone (or first unfinished milestone). */
export function nextSlice(roadmap, milestoneId = null) {
  const list = milestoneId
    ? roadmap.milestones.filter((m) => m.id.toLowerCase() === milestoneId.toLowerCase())
    : roadmap.milestones;
  for (const milestone of list) {
    const inProgress = milestone.slices.find((s) => s.status === "in_progress");
    if (inProgress) return { milestone, slice: inProgress };
    const todo = milestone.slices.find((s) => s.status === "todo");
    if (todo) return { milestone, slice: todo };
  }
  return null;
}
