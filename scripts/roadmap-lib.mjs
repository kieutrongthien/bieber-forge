// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Deterministic parser for docs/roadmap.md (or .claude/roadmap.md). Zero dependencies.
const stripMd = (cell) => cell.trim().replace(/^[`*\s]+|[`*\s]+$/g, "");

/** Parses a Bieber Forge roadmap Markdown document into structured Milestones and Slices. */
export function parseRoadmap(markdown) {
  const clean = (markdown ?? "").replace(/<!--[\s\S]*?-->/g, "");
  const statusMatch = clean.match(/^Status:\s*(\S+)/mi)?.[1]?.toLowerCase() ?? "unknown";
  const status = statusMatch === "approved" || statusMatch === "draft" ? statusMatch : "unknown";

  const milestones = [];
  let current = null;
  let headers = null;

  for (const rawLine of clean.split(/\r?\n/)) {
    const line = rawLine.trim();
    const heading = line.match(/^###\s+([A-Za-z0-9._-]+)\s*(?:[—–-]\s*(.*))?$/);
    if (heading) {
      current = { id: heading[1], title: (heading[2] ?? "").trim(), slices: [] };
      milestones.push(current);
      headers = null;
      continue;
    }
    if (!current || !line.startsWith("|")) {
      if (line && !line.startsWith("|")) headers = null;
      continue;
    }
    const cells = line.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (!headers) {
      headers = cells.map((c) => c.toLowerCase());
      continue;
    }
    const col = (name) => {
      const idx = headers.findIndex((h) => h.includes(name));
      return idx === -1 ? "" : (cells[idx] ?? "");
    };
    const id = stripMd(col("slice"));
    if (!id) continue;
    const reqs = [...new Set(col("requirement").match(/\bREQ-\d+\b/g) ?? [])];
    current.slices.push({
      id,
      goal: col("goal"),
      reqs,
      risk: stripMd(col("risk")).toLowerCase() || "medium",
      status: stripMd(col("status")).toLowerCase() || "todo",
      demoCriteria: col("demo"),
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
