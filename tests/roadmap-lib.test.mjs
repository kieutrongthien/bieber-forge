// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { markSliceStatus, nextSlice, parseRoadmap } from "../scripts/roadmap-lib.mjs";
import { put, ROOT, temp } from "./helpers.mjs";

test("parseRoadmap parses templates/files/roadmap.md (draft, M0 5-col, M1 6-col)", () => {
  const raw = fs.readFileSync(path.join(ROOT, "templates/files/roadmap.md"), "utf8");
  const r = parseRoadmap(raw);
  assert.equal(r.status, "draft");
  assert.equal(r.milestones.length, 3);
  assert.equal(r.milestones[0].id, "M0");
  assert.equal(r.milestones[0].slices[0].id, "M0.1");
  assert.equal(r.milestones[1].id, "M1");
  assert.equal(r.milestones[1].slices[0].id, "S1.1");
  assert.deepEqual(r.milestones[1].slices[0].reqs, ["REQ-01"]);
  assert.equal(r.milestones[1].slices[0].risk, "medium");
  assert.equal(r.milestones[1].slices[0].status, "todo");
});

test("parseRoadmap strips HTML comments, handles backtick/bold markdown, and nextSlice picks in_progress before todo", () => {
  const md = `# Delivery Roadmap: App
Status: approved 2026-12-28

<!--
### M9 — Ignored
| S9.1 | Fake | REQ-99 | large | todo | nope |
-->

## Milestones

### M1 — Core MVP

| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| \`S1.1\` | Auth | REQ-01 | **large** | \`done\` | User signs in |
| S1.2 | Billing | REQ-02, REQ-03 | large | todo | Charges card |
| S1.3 | Receipts | REQ-04 | medium | in_progress | Downloads PDF |

### M2 — Polish

| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S2.1 | Export | REQ-05 | small | done | CSV downloads |
`;
  const r = parseRoadmap(md);
  assert.equal(r.status, "approved");
  assert.equal(r.milestones.length, 2);
  const pick = nextSlice(r, "M1");
  assert.equal(pick.slice.id, "S1.3", "in_progress slice must resume before todo");
  assert.equal(pick.milestone.id, "M1");
  assert.equal(nextSlice(r, "M2"), null, "completed milestone returns null");
});

test("parseRoadmap ignores Requirement coverage matrix and handles bold status, colon heading, and in-progress aliases (C1, I14)", () => {
  const tpl = fs.readFileSync(path.join(ROOT, "templates/files/roadmap.md"), "utf8");
  const parsedTpl = parseRoadmap(tpl);
  const m2 = parsedTpl.milestones.find((m) => m.id === "M2");
  assert.equal(m2.slices.length, 1, "coverage matrix rows must NOT bleed into M2.slices");

  const quirky = `# Delivery Roadmap
Status: **approved** 2026-12-28

### M1: Core MVP

| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | Auth | REQ-01 | medium | in-progress | Signs in |
| S1.2 | Cart | REQ-02 | small | todo | Adds item |

## Requirement coverage matrix

| Requirement | Mapped Slice(s) | Verification |
| --- | --- | --- |
| REQ-01 | S1.1 | test |
`;
  const r = parseRoadmap(quirky);
  assert.equal(r.status, "approved");
  assert.equal(r.milestones.length, 1);
  assert.equal(r.milestones[0].id, "M1");
  assert.equal(r.milestones[0].slices.length, 2);
  assert.equal(r.milestones[0].slices[0].status, "in_progress");
  assert.equal(nextSlice(r, "M1").slice.id, "S1.1");
});

test("parseRoadmap resets non-slice table headers on blank line and ignores ### headings outside ## Milestones (Task 6)", () => {
  const md = `# Roadmap
Status: approved 2026-12-28

## Milestones

### M1 — Core

| Note | Detail |
| --- | --- |
| Owner | PO |

| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | Auth | REQ-01 | medium | todo | Signs in |

## Notes

### Out-of-scope thoughts
Nothing here.
`;
  const r = parseRoadmap(md);
  assert.equal(r.milestones.length, 1, "### under ## Notes must NOT create a fake 0-slice milestone");
  assert.equal(r.milestones[0].slices.length, 1, "blank line between non-slice table and slice table must reset headers");
  assert.equal(r.milestones[0].slices[0].id, "S1.1");
});

test("parseRoadmap parses optional Depends and Paths columns, nextSlice honors Depends, and markSliceStatus updates status cleanly", () => {
  const md = `# Roadmap
Status: approved 2026-12-29

## Milestones

### M1 — Core

| Slice | Goal | Requirements | Depends | Paths | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1.1 | Blocked on S1.2 | REQ-01 | S1.2 | src/a/** | medium | todo | A works |
| S1.2 | Foundation | REQ-02 | none | src/b/**, tests/b/** | small | todo | B works |
`;
  const r = parseRoadmap(md);
  assert.deepEqual(r.milestones[0].slices[0].depends, ["S1.2"]);
  assert.deepEqual(r.milestones[0].slices[0].paths, ["src/a/**"]);
  assert.deepEqual(r.milestones[0].slices[1].depends, []);
  assert.deepEqual(r.milestones[0].slices[1].paths, ["src/b/**", "tests/b/**"]);
  assert.equal(nextSlice(r, "M1").slice.id, "S1.2", "nextSlice must skip S1.1 until S1.2 is done");

  const dir = temp("roadmap");
  put(dir, { "roadmap.md": md });
  const fp = path.join(dir, "roadmap.md");
  assert.equal(markSliceStatus(fp, "S1.2", "done"), true);
  const after = parseRoadmap(fs.readFileSync(fp, "utf8"));
  assert.equal(after.milestones[0].slices[1].status, "done");
  assert.equal(nextSlice(after, "M1").slice.id, "S1.1", "S1.1 becomes runnable once S1.2 is done");

  // M3: nextSlice without milestoneId must NOT jump past a blocked unfinished milestone M1 into M2.
  const blockedM1 = parseRoadmap(`# Roadmap\nStatus: approved\n## Milestones\n### M1 — Core\n| Slice | Goal | Status |\n| --- | --- | --- |\n| S1.1 | Blocked | blocked |\n### M2 — Later\n| Slice | Goal | Status |\n| --- | --- | --- |\n| S2.1 | Next | todo |\n`);
  assert.equal(nextSlice(blockedM1, null), null, "nextSlice must stop at unfinished blocked milestone M1 instead of skipping to M2");
});
