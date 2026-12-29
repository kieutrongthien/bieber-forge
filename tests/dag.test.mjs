// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPathLeaseCompliance, computeDryRunWaves, pathsOverlap, pickReadyBatch, validateRoadmapDag } from "../scripts/dag-lib.mjs";
import { parseRoadmap } from "../scripts/roadmap-lib.mjs";

const DAG_MD = `# Delivery Roadmap: Shop
Status: approved 2026-12-29

## Milestones

### M1 — Core MVP

| Slice | Goal | Requirements | Depends | Paths | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1.1 | Foundation | REQ-01 | - | src/core/** | medium | done | Core builds |
| S1.2 | API | REQ-02 | S1.1 | src/api/**, tests/api/** | medium | todo | API responds |
| S1.3 | UI | REQ-03 | S1.1 | src/ui/**, tests/ui/** | medium | todo | UI renders |
| S1.4 | API v2 | REQ-04 | S1.1 | src/api-v2/** | small | todo | V2 responds |
| S1.5 | Integration | REQ-05 | S1.2, S1.3 | - | large | todo | Full flow |
`;

test("validateRoadmapDag accepts valid DAGs and detects unknown dependencies and cycles", () => {
  const valid = parseRoadmap(DAG_MD);
  assert.deepEqual(validateRoadmapDag(valid).errors, []);

  const broken = parseRoadmap(`# Roadmap
Status: approved
## Milestones
### M1 — Core
| Slice | Goal | Depends | Status |
| --- | --- | --- | --- |
| S1.1 | A | S1.2 | todo |
| S1.2 | B | S1.1 | todo |
| S1.3 | C | S9.9 | todo |
`);
  const { errors } = validateRoadmapDag(broken);
  assert.ok(errors.some((e) => e.code === "roadmap-dep-unknown" && e.slice === "S1.3"), JSON.stringify(errors));
  assert.ok(errors.some((e) => e.code === "roadmap-dag-cycle"), JSON.stringify(errors));
});

test("pathsOverlap treats empty paths as exclusive, distinguishes sibling prefixes, and detects overlapping ancestors/wildcards", () => {
  assert.equal(pathsOverlap([], ["src/api/**"]), true, "empty paths must be exclusive");
  assert.equal(pathsOverlap(["src/api/**"], []), true, "empty paths must be exclusive");
  assert.equal(pathsOverlap(["src/api/**"], ["src/ui/**"]), false);
  assert.equal(pathsOverlap(["src/api/**"], ["src/api-v2/**"]), false, "src/api vs src/api-v2 must not overlap");
  assert.equal(pathsOverlap(["src/**"], ["src/api/users.js"]), true);
  assert.equal(pathsOverlap(["src/api/users.js"], ["src/api/**"]), true);
  assert.equal(pathsOverlap(["*.json"], ["package.json"]), true, "repo-wide wildcard overlaps");
});

test("pickReadyBatch selects disjoint ready slices and serializes exclusive slices; computeDryRunWaves groups waves", () => {
  const r = parseRoadmap(DAG_MD);
  const batch2 = pickReadyBatch(r, "M1", { inFlight: [], maxBatch: 2 });
  assert.deepEqual(batch2.map((x) => x.slice.id), ["S1.2", "S1.3"]);

  const batchWithInFlight = pickReadyBatch(r, "M1", { inFlight: ["S1.2"], maxBatch: 2 });
  assert.deepEqual(batchWithInFlight.map((x) => x.slice.id), ["S1.3", "S1.4"]);

  const dry = computeDryRunWaves(r, "M1", 2, 10);
  assert.equal(dry.milestone, "M1");
  assert.deepEqual(dry.waves, [["S1.2", "S1.3"], ["S1.4"], ["S1.5"]]);
  assert.deepEqual(dry.planned, ["S1.2", "S1.3", "S1.4", "S1.5"]);

  // Exclusive (empty Paths) slice must never share a wave with another slice.
  const exclusive = parseRoadmap(`# Roadmap
Status: approved
## Milestones
### M1 — Core
| Slice | Goal | Paths | Status |
| --- | --- | --- | --- |
| S1.1 | A | src/a/** | todo |
| S1.2 | Shared | - | todo |
| S1.3 | B | src/b/** | todo |
`);
  const exBatch = pickReadyBatch(exclusive, "M1", { inFlight: [], maxBatch: 3 });
  assert.deepEqual(exBatch.map((x) => x.slice.id), ["S1.1", "S1.3"]);
  assert.deepEqual(pickReadyBatch(exclusive, "M1", { inFlight: ["S1.1"], maxBatch: 3 }).map((x) => x.slice.id), ["S1.3"]);
});

test("checkPathLeaseCompliance allows in-lease and metadata paths and flags out-of-lease files", () => {
  const ok = checkPathLeaseCompliance(["src/api/users.js", "docs/roadmap.md", ".claude/HANDOFF.md"], ["src/api/**"], ["docs/roadmap.md", ".claude/HANDOFF.md"]);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.violations, []);

  const bad = checkPathLeaseCompliance(["src/api/users.js", "src/ui/App.tsx"], ["src/api/**"], ["docs/roadmap.md"]);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.violations, ["src/ui/App.tsx"]);

  // Exclusive empty lease allows any file
  assert.equal(checkPathLeaseCompliance(["anywhere/file.js"], [], []).ok, true);
});

test("dag review regressions: mid-segment wildcard & unanchored glob overlap, brace globs, duplicate Slice ID error (C10, I11)", () => {
  // C10: mid-segment wildcard `src/a*` MUST overlap `src/app/**`, and unanchored `foo.json` MUST overlap `src/api/**`.
  assert.equal(pathsOverlap(["src/a*"], ["src/app/**"]), true, "src/a* matches src/app and must overlap");
  assert.equal(pathsOverlap(["foo.json"], ["src/api/**"]), true, "unanchored foo.json matches src/api/foo.json and must overlap");

  // I11: brace glob `src/{a,b}/**` must parse intact and match both branches.
  const braceRd = parseRoadmap(`# Roadmap\nStatus: approved\n## Milestones\n### M1 — Core\n| Slice | Goal | Paths | Status |\n| --- | --- | --- | --- |\n| S1.1 | Multi | src/{a,b}/**, tests/ab/** | todo |\n`);
  assert.deepEqual(braceRd.milestones[0].slices[0].paths, ["src/{a,b}/**", "tests/ab/**"]);
  assert.equal(checkPathLeaseCompliance(["src/a/x.js", "src/b/y.js"], braceRd.milestones[0].slices[0].paths, []).ok, true);

  // I11: duplicate Slice IDs must report error instead of silently overwriting.
  const dupRd = parseRoadmap(`# Roadmap\nStatus: approved\n## Milestones\n### M1 — Core\n| Slice | Goal | Status |\n| --- | --- | --- |\n| S1.1 | First | todo |\n| S1.1 | Second | todo |\n`);
  assert.ok(validateRoadmapDag(dupRd).errors.some((e) => e.code === "roadmap-duplicate-slice"), "duplicate slice ID must be reported");
});

test("dag double-check regressions: wildcards inside brace globs do not throw SyntaxError and match properly (I5)", () => {
  const res = checkPathLeaseCompliance(["src/a.js", "src/b.ts", "src/api/foo.js"], ["src/{*.js,*.ts}", "src/{api/*.js,ui/*.ts}"], []);
  assert.equal(res.ok, true, JSON.stringify(res));
  const bad = checkPathLeaseCompliance(["src/c.css"], ["src/{*.js,*.ts}"], []);
  assert.equal(bad.ok, false);
});
