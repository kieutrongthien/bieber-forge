// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// The map of the documents, and what the audit says about them.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { docsMap, judge } from "../scripts/docs-map.mjs";
import { audit } from "../scripts/audit.mjs";
import { commit, git, project, put, run, script } from "./helpers.mjs";

const DAY = 86400e3;
const now = Date.now();
const log = (o) => new Map(Object.entries(o).map(([f, times]) => [f, { times: times.map((d) => now - d * DAY), first: now - Math.max(...times) * DAY }]));
const PLAN = "# P\n- [ ] Task\n  - Create: `src/a.js`\n  - Create: `src/b.js`\n  - Modify: `src/old.js`\nExample: `demo/x.js`\n";
const verdict = (text, { age = 30, files = {}, ...more } = {}) => { const l = log(files); return judge(text, { planned: now - age * DAY, log: l, exists: (f) => l.has(f), now, ...more })[0]; };

test("docs map: the status of a plan follows from what was built, not from its boxes", () => {
  assert.equal(verdict(PLAN, { files: { "src/a.js": [20], "src/b.js": [20] } }), "done");
  assert.equal(verdict(PLAN, { files: { "src/a.js": [20] } }), "open");
  assert.equal(verdict(PLAN, { age: 90, files: { "src/a.js": [80] } }), "unclear", "half built and then left");
  assert.equal(verdict(PLAN, { age: 90 }), "dropped");
  assert.equal(verdict(PLAN, { age: 30 }), "unclear");
  assert.equal(verdict(PLAN, { age: 3 }), "open");
  assert.equal(verdict(PLAN, { files: { "src/a.js": [300, 10], "src/b.js": [300, 10] } }), "unclear", "files that were there before prove nothing");
  assert.equal(verdict("- [x] a\n- [x] b\n"), "done");
  assert.equal(verdict("- [x] a\n- [ ] b\n"), "open");
  assert.equal(verdict("Status: superseded by b\n- [x] a\n"), "dropped");
  assert.equal(verdict("Status: implemented\n- [ ] a\n"), "done");
  assert.equal(verdict("- [ ] a\n", { branchMerged: "feat/x" }), "done");
});

test("docs map: kinds, and what the entry files lead to", () => {
  const dir = project({
    "AGENTS.md": "[a](docs/a.md) and `docs/adr/`", "README.md": "# x", "CHANGELOG.md": "- [ ] x", ".github/PULL_REQUEST_TEMPLATE.md": "- [ ] x",
    "docs/a.md": "see [the other](b%20c.md#top) and [web](https://x.y/docs/lost.md)", "docs/b c.md": "x", "docs/adr/1.md": "x", "docs/lost.md": "x",
    "docs/pricing-plans.md": "What we sell", "docs/release-plan.md": "- [ ] x", "specs/login.md": "x", "docs/work/w.md": "Status: draft", "docs/archive/old.md": "- [ ] x",
    "tests/fixtures/plans/x.md": "- [ ] x", "packages/ui/README.md": "x",
  });
  const map = docsMap(dir);
  const kinds = Object.fromEntries(map.docs.map((d) => [d.file, d.kind]));
  assert.deepEqual(kinds, {
    "AGENTS.md": "entry", "README.md": "entry", "CHANGELOG.md": "standard", ".github/PULL_REQUEST_TEMPLATE.md": "tool", "docs/a.md": "doc", "docs/b c.md": "doc", "docs/adr/1.md": "doc",
    "docs/lost.md": "doc", "docs/pricing-plans.md": "doc", "docs/release-plan.md": "plan", "specs/login.md": "plan", "docs/work/w.md": "work", "docs/archive/old.md": "archive",
    "tests/fixtures/plans/x.md": "sample", "packages/ui/README.md": "standard",
  });
  assert.deepEqual(map.docs.filter((d) => d.kind === "doc" && !d.reachable).map((d) => d.file), ["docs/lost.md", "docs/pricing-plans.md"]);
});

test("docs map: reads the evidence from git, changes nothing, and works without git", () => {
  const dir = project({ "AGENTS.md": "x", "docs/plans/p.md": PLAN });
  put(dir, { "src/a.js": "1", "src/b.js": "1" }); commit(dir);
  git(dir, "rm", "-q", "src/b.js"); commit(dir); // built, and removed later
  const before = git(dir, "status", "--porcelain");
  assert.equal(docsMap(dir).docs.find((d) => d.kind === "plan").status, "done");
  const r = run(dir, script("docs-map.mjs"), []);
  assert.match(r.out, /Probably done \(1\):\n- docs\/plans\/p\.md: 2 of 2 new files it names were built/);
  assert.equal(git(dir, "status", "--porcelain"), before);
  const plain = project({ "docs/plans/p.md": PLAN }, { repo: false });
  assert.equal(docsMap(plain).docs[0].status, "open");
  assert.match(run(project({}), script("docs-map.mjs"), []).out, /Entry files: none\nDocuments: 0/);
});

test("docs map: ticked boxes do not count when the work was taken out again, and a file that moved is not gone", () => {
  const dir = project({ "AGENTS.md": "x", "docs/plans/pdf.md": "- [x] Create: `src/pdf.js`\n- [x] Create: `tests/pdf.test.js`\n", "docs/plans/csv.md": "- [x] Create: `src/csv.js`\n- [x] Create: `tests/csv.test.js`\n" });
  put(dir, { "src/pdf.js": "1", "tests/pdf.test.js": "1", "src/csv.js": "1", "tests/csv.test.js": "1" }); commit(dir);
  git(dir, "rm", "-q", "src/pdf.js", "tests/pdf.test.js"); put(dir, { "src/out/keep.js": "1" }); git(dir, "mv", "src/csv.js", "src/out/csv.js"); commit(dir);
  const of = (name) => docsMap(dir).docs.find((d) => d.file.endsWith(name));
  assert.deepEqual([of("pdf.md").status, of("csv.md").status], ["unclear", "done"]);
  assert.match(of("pdf.md").reason, /2 of 2 new files it names were built and removed again/);
});

test("audit: scattered plans, finished plans with open boxes, plans without a status, and lost documents", () => {
  const dir = project({ "AGENTS.md": "x", "CLAUDE.md": "@AGENTS.md", "docs/plans/p.md": PLAN, "specs/q.md": "Status: draft\nsome day", "docs/lost.md": "x", "docs/work/a.md": "# A\nStatus: approved\n## Now\ngo\n" });
  put(dir, { "src/a.js": "1", "src/b.js": "1" }); commit(dir);
  const codes = () => Object.fromEntries(audit(dir).findings.map((f) => [f.code, f.message]));
  const first = codes();
  assert.match(first["plan-scattered"], /2 plans lie in 2 folders: docs\/plans, specs/);
  assert.match(first["plan-done-but-open"], /1 open boxes[\s\S]*docs\/plans\/p\.md/);
  assert.match(first["doc-unreachable"], /docs\/lost\.md/);
  // Tidied up: nothing is left to say.
  fs.mkdirSync(path.join(dir, "docs/archive"));
  git(dir, "mv", "docs/plans/p.md", "docs/archive/p.md"); git(dir, "mv", "specs/q.md", "docs/archive/q.md"); put(dir, { "AGENTS.md": "[l](docs/lost.md)" });
  const left = Object.keys(codes()).filter((c) => /^(plan|doc)-/.test(c));
  assert.deepEqual(left, []);
});

test("audit: a setup whose instructions do not name forge-status is reported", () => {
  const dir = project({ "AGENTS.md": "# Shop", "CLAUDE.md": "@AGENTS.md", "src/a.js": "1" });
  const told = () => audit(dir).findings.some((f) => f.code === "status-not-named");
  assert.equal(told(), false, "a project that was never set up");
  assert.equal(run(dir, script("apply.mjs"), ["--dir", ".", "--mode", "shared"]).code, 0);
  assert.equal(told(), true);
  put(dir, { "AGENTS.md": "# Shop\nStart: `node .claude/hooks/forge-status.mjs`" });
  assert.equal(told(), false);
});

test("audit: a plan nobody can judge is reported as unknown", () => {
  const dir = project({ "AGENTS.md": "x", "docs/plans/q.md": "An idea" }, { repo: false });
  const old = new Date(now - 100 * DAY);
  fs.utimesSync(path.join(dir, "docs/plans/q.md"), old, old);
  const f = audit(dir).findings.find((x) => x.code === "plan-status-unknown");
  assert.match(f.message, /docs\/plans\/q\.md \(nothing in it or in git says so, 100 days old\)/);
});
