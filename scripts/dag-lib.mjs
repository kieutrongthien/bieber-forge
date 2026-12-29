// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Roadmap DAG validator, conservative path-lease overlap detector, and parallel wave scheduler. Zero dependencies.
import { depsSatisfied } from "./roadmap-lib.mjs";

const normPath = (p) => String(p ?? "").replace(/\\/g, "/").replace(/^\.\/+/, "").replace(/\/+$/, "");

function staticPrefix(pattern) {
  const clean = normPath(pattern);
  // Unanchored pattern without a slash matches anywhere in the repo (conservative overlap).
  if (!clean.includes("/")) return "";
  const idx = clean.search(/[*?[{]/);
  if (idx === -1) return clean;
  // If a glob metacharacter appears mid-segment (e.g., `src/a*`), truncate back to the last directory boundary.
  const raw = idx > 0 && clean[idx - 1] !== "/"
    ? clean.slice(0, Math.max(0, clean.lastIndexOf("/", idx)))
    : clean.slice(0, idx);
  return raw.replace(/\/+$/, "");
}

function globBody(str) {
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (str.startsWith("**/", i)) { out += "(?:.*/)?"; i += 2; continue; }
    if (str.startsWith("**", i)) { out += ".*"; i += 1; continue; }
    if (ch === "*") { out += "[^/]*"; continue; }
    if (ch === "?") { out += "[^/]"; continue; }
    if (ch === "{") {
      const close = str.indexOf("}", i);
      if (close !== -1) {
        const alts = str.slice(i + 1, close).split(",").map((s) => globBody(s));
        out += `(?:${alts.join("|")})`;
        i = close;
        continue;
      }
    }
    out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return out;
}

function globToRegex(pattern) {
  const clean = normPath(pattern);
  const body = globBody(clean);
  return new RegExp(clean.includes("/") ? `^${body}(?:/.*)?$` : `(?:^|/)${body}(?:/.*)?$`);
}

function singlePatternOverlaps(a, b) {
  const pa = staticPrefix(a);
  const pb = staticPrefix(b);
  if (!pa || !pb) return true; // repo-wide wildcard overlaps everything
  if (pa === pb) return true;
  if (pb.startsWith(`${pa}/`) || pa.startsWith(`${pb}/`)) return true;
  return false;
}

/**
 * Conservative path-lease overlap check.
 * Empty `paths` represents an exclusive repo lease (`["**"]`) and always overlaps everything.
 */
export function pathsOverlap(pathsA, pathsB) {
  const a = Array.isArray(pathsA) ? pathsA.filter(Boolean) : [];
  const b = Array.isArray(pathsB) ? pathsB.filter(Boolean) : [];
  if (!a.length || !b.length) return true;
  for (const pa of a) {
    for (const pb of b) {
      if (singlePatternOverlaps(pa, pb)) return true;
    }
  }
  return false;
}

/** Validates roadmap slice dependencies for unknown references and dependency cycles (3-color DFS). */
export function validateRoadmapDag(roadmap) {
  const errors = [];
  const sliceMap = new Map();
  const slices = [];
  for (const m of roadmap?.milestones ?? []) {
    for (const s of m.slices ?? []) {
      const key = s.id.toLowerCase();
      if (sliceMap.has(key)) {
        errors.push({
          code: "roadmap-duplicate-slice",
          slice: s.id,
          message: `Duplicate slice ID "${s.id}" found in roadmap`,
        });
        continue;
      }
      sliceMap.set(key, s);
      slices.push(s);
    }
  }

  for (const s of slices) {
    for (const dep of s.depends ?? []) {
      if (!sliceMap.has(dep.toLowerCase())) {
        errors.push({
          code: "roadmap-dep-unknown",
          slice: s.id,
          message: `Slice ${s.id} depends on unknown slice "${dep}"`,
        });
      }
    }
  }

  // 0 = unvisited, 1 = visiting, 2 = done
  const color = new Map();
  const stack = [];
  const reportedCycles = new Set();

  const dfs = (idKey) => {
    color.set(idKey, 1);
    const cur = sliceMap.get(idKey);
    stack.push(cur.id);
    for (const dep of cur.depends ?? []) {
      const depKey = dep.toLowerCase();
      if (!sliceMap.has(depKey)) continue;
      const st = color.get(depKey) ?? 0;
      if (st === 1) {
        const startIdx = stack.findIndex((x) => x.toLowerCase() === depKey);
        const chain = [...stack.slice(startIdx), sliceMap.get(depKey).id];
        const sig = chain.map((x) => x.toLowerCase()).join("->");
        if (!reportedCycles.has(sig)) {
          reportedCycles.add(sig);
          errors.push({
            code: "roadmap-dag-cycle",
            slice: cur.id,
            message: `Dependency cycle detected: ${chain.join(" -> ")}`,
          });
        }
      } else if (st === 0) {
        dfs(depKey);
      }
    }
    stack.pop();
    color.set(idKey, 2);
  };

  for (const s of slices) {
    const key = s.id.toLowerCase();
    if ((color.get(key) ?? 0) === 0) dfs(key);
  }

  return { errors };
}

/**
 * Picks up to `maxBatch` runnable, path-disjoint slices in the active milestone whose dependencies are `done`.
 * Exclusive slices (empty `paths`) only run alone when nothing is in-flight or already picked.
 */
export function pickReadyBatch(roadmap, milestoneId = null, { inFlight = [], maxBatch = 1 } = {}) {
  const inFlightSet = new Set(inFlight.map((id) => id.toLowerCase()));
  const allSlices = roadmap.milestones.flatMap((m) => m.slices);
  const doneIds = new Set(allSlices.filter((s) => s.status === "done").map((s) => s.id.toLowerCase()));
  const inFlightSlices = allSlices.filter((s) => inFlightSet.has(s.id.toLowerCase()));

  const list = milestoneId
    ? roadmap.milestones.filter((m) => m.id.toLowerCase() === milestoneId.toLowerCase())
    : roadmap.milestones;
  const target = list.find((m) => m.slices.some((s) => s.status !== "done"));
  if (!target) return [];

  const candidates = [
    ...target.slices.filter((s) => s.status === "in_progress"),
    ...target.slices.filter((s) => s.status === "todo"),
  ].filter((s) => !inFlightSet.has(s.id.toLowerCase()) && depsSatisfied(s, doneIds));

  const picked = [];
  for (const s of candidates) {
    if (picked.length >= maxBatch) break;
    const active = [...inFlightSlices, ...picked.map((x) => x.slice)];
    if (active.some((other) => pathsOverlap(s.paths, other.paths))) continue;
    picked.push({ milestone: target, slice: s });
  }
  return picked;
}

/** Simulates parallel execution waves for `factory-loop --dry-run --parallel <N>`. */
export function computeDryRunWaves(roadmap, milestoneId = null, maxBatch = 1, maxSlices = 50) {
  const clone = {
    status: roadmap.status,
    milestones: roadmap.milestones.map((m) => ({
      ...m,
      slices: m.slices.map((s) => ({ ...s, depends: [...(s.depends ?? [])], paths: [...(s.paths ?? [])] })),
    })),
  };
  const target = milestoneId
    ? clone.milestones.find((m) => m.id.toLowerCase() === milestoneId.toLowerCase())
    : clone.milestones.find((m) => m.slices.some((s) => s.status !== "done"));
  if (!target) return { milestone: milestoneId, planned: [], waves: [] };

  const waves = [];
  const planned = [];
  while (planned.length < maxSlices) {
    const remaining = maxSlices - planned.length;
    const batch = pickReadyBatch(clone, target.id, { inFlight: [], maxBatch: Math.min(maxBatch, remaining) });
    if (!batch.length) break;
    waves.push(batch.map((x) => x.slice.id));
    for (const item of batch) {
      item.slice.status = "done";
      planned.push(item.slice.id);
    }
  }
  return { milestone: target.id, planned, waves };
}

/** Verifies every changed file stays within the slice's declared `Paths` lease (ignoring metadata paths). */
export function checkPathLeaseCompliance(changedFiles, slicePaths, allowedMeta = []) {
  const lease = Array.isArray(slicePaths) ? slicePaths.filter(Boolean) : [];
  if (!lease.length) return { ok: true, violations: [] };
  const allowSet = new Set(allowedMeta.map(normPath));
  const regexes = lease.map(globToRegex);
  const violations = [];
  for (const raw of changedFiles ?? []) {
    const rel = normPath(raw);
    if (!rel || allowSet.has(rel)) continue;
    if (!regexes.some((re) => re.test(rel))) violations.push(rel);
  }
  return { ok: violations.length === 0, violations };
}
