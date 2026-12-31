// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { buildTraceMatrix } from "../scripts/trace-matrix.mjs";
import { apply, commit, git, project, put, ROOT, run } from "./helpers.mjs";

const TRACE_SCRIPT = path.join(ROOT, "scripts", "trace-matrix.mjs");

test("buildTraceMatrix correlates brief REQ-xx, roadmap slices, git feat(S1.x): commits, holdout metadata, and telemetry without leaking holdout internals", () => {
  const dir = project({
    "docs/project-brief.md": [
      "# Project Brief: Billing",
      "Status: confirmed 2026-12-29",
      "",
      "- **REQ-01**: Users can charge a card",
      "- **REQ-02**: Duplicate charge is refused",
      "- **REQ-03**: Export monthly CSV",
      "- **REQ-04**: Unmapped future requirement",
    ].join("\n"),
    "docs/roadmap.md": [
      "# Delivery Roadmap: Billing",
      "Status: approved 2026-12-29",
      "",
      "## Milestones",
      "",
      "### M1 — Core MVP",
      "",
      "| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |",
      "| --- | --- | --- | --- | --- | --- |",
      "| S1.1 | Charge card | REQ-01 | medium | done | Card charges |",
      "| S1.2 | Idempotent charge | REQ-02 | large | done | Second charge refused |",
      "| S1.3 | CSV export | REQ-03 | small | done | CSV downloads |",
    ].join("\n"),
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", ".forge-holdouts");
  // Secret holdout manifest with a private command + symptomOnFail that MUST NEVER leak into trace-matrix output!
  put(dir, {
    ".forge-holdouts/manifest.json": JSON.stringify({
      version: 1,
      scenarios: [
        {
          id: "H-01",
          req: "REQ-02",
          slice: "S1.2",
          milestone: "M1",
          command: "node secret_holdout_oracle_NEVER_LEAK.js",
          symptomOnFail: "SECRET_SYMPTOM_DO_NOT_LEAK",
        },
      ],
    }),
  });
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "chore: setup");

  // S1.1 commit touches a real test file -> verified
  put(dir, { "src/charge.js": "export const charge = () => 1;\n", "tests/charge.test.js": "assert(1);\n" });
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "feat(S1.1): implement card charging");

  // S1.2 commit touches NO test file, but holdout H-01 passed in a loop run -> verified
  put(dir, { "src/idempotent.js": "export const dedupe = () => true;\n" });
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "feat(S1.2): add idempotent dedupe");

  // S1.3 commit touches NO test file and has NO holdout and NO passing loop run -> unverified_done!
  put(dir, { "src/csv.js": "export const toCsv = () => '';\n" });
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "feat(S1.3): add CSV export");

  const logDir = path.join(dir, ".git", "forge", "loop-runs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(path.join(logDir, "001.json"), JSON.stringify({ milestone: "M1", runs: [{ milestone: "M1", slice: "S1.2", attempt: 1, passed: true, checkPassed: null, holdoutPassed: true }] }));

  const res = buildTraceMatrix(dir, { milestone: "M1", write: true });
  const byReq = Object.fromEntries(res.requirements.map((r) => [r.id, r]));

  assert.equal(byReq["REQ-01"].status, "verified", JSON.stringify(byReq["REQ-01"]));
  assert.equal(byReq["REQ-02"].status, "verified", JSON.stringify(byReq["REQ-02"]));
  assert.deepEqual(byReq["REQ-02"].holdouts, ["H-01"]);
  assert.equal(byReq["REQ-03"].status, "unverified_done", JSON.stringify(byReq["REQ-03"]));
  assert.equal(byReq["REQ-04"].status, "orphan", JSON.stringify(byReq["REQ-04"]));

  // Zero holdout command/symptom leakage!
  const serialized = JSON.stringify(res) + res.markdown;
  assert.ok(!serialized.includes("secret_holdout_oracle_NEVER_LEAK"), "holdout command must NEVER leak");
  assert.ok(!serialized.includes("SECRET_SYMPTOM_DO_NOT_LEAK"), "holdout symptomOnFail must NEVER leak");

  // Demo bundle written cleanly under .git/forge/demos/ without dirtying working tree!
  assert.ok(res.bundlePath && fs.existsSync(res.bundlePath), "expected stamped bundle file");
  assert.ok(res.latestBundlePath && fs.existsSync(res.latestBundlePath), "expected -latest.md bundle file");
  assert.equal(git(dir, "status", "--porcelain").trim(), "", "writing demo bundle must NEVER dirty the git working tree");

  // CLI --json smoke check
  const cli = run(dir, TRACE_SCRIPT, ["--dir", dir, "--milestone", "M1", "--json"]);
  assert.equal(cli.code, 0, cli.err);
  assert.equal(cli.json().summary.verified, 2);
  assert.equal(cli.json().summary.unverifiedDone, 1);
  assert.equal(cli.json().summary.orphan, 1);
});

test("trace-matrix review regressions: latest loop run overwrites sticky-OR, holdout recurringGuards never leak, loop-verified proof renders clearly, breaking feat! and table brief parsed (I9, I10, M4)", () => {
  const dir = project({
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n| ID | Description |\n| --- | --- |\n| REQ-01 | Table checkout description |\n| REQ-02 | Loop verified feature |\n",
    "docs/roadmap.md": `# Roadmap
Status: approved 2026-12-29
## Milestones
### M1 — Core
| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | Checkout | REQ-01 | medium | done | ok |
| S1.2 | Billing | REQ-02 | small | done | ok |
`,
  });
  apply(dir, "--mode", "shared", "--check", "true", "--holdout", "off");
  commit(dir);

  put(dir, { "src/a.js": "export const a = 1;\n" });
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "feat(S1.1)!: breaking checkout refactor");

  // Write two loop logs: first fails holdout twice (creating recurring holdout symptom), passes S1.1;
  // second regresses S1.1 (passed: false) and passes S1.2 (holdoutPassed undefined).
  const logDir = path.join(dir, ".git", "forge", "loop-runs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(path.join(logDir, "001.json"), JSON.stringify({
    milestone: "M1",
    outcome: "blocked",
    spent: 0.4,
    runs: [
      { milestone: "M1", slice: "S1.1", attempt: 1, passed: true, checkPassed: true, usd: 0.1, seconds: 2 },
      { milestone: "M1", slice: "S1.2", attempt: 1, passed: false, checkPassed: true, holdoutPassed: false, holdoutSymptoms: ["TOP_SECRET_SYMPTOM_99"], usd: 0.1, seconds: 2 },
      { milestone: "M1", slice: "S1.2", attempt: 2, passed: false, checkPassed: true, holdoutPassed: false, holdoutSymptoms: ["TOP_SECRET_SYMPTOM_99"], usd: 0.2, seconds: 2 },
    ],
  }));
  fs.writeFileSync(path.join(logDir, "002.json"), JSON.stringify({
    milestone: "M1",
    outcome: "milestone_demo",
    spent: 0.2,
    runs: [
      { milestone: "M1", slice: "S1.1", attempt: 1, passed: false, checkPassed: false, usd: 0.1, seconds: 2 },
      { milestone: "M1", slice: "S1.2", attempt: 1, passed: true, checkPassed: true, usd: 0.1, seconds: 2 },
    ],
  }));

  const res = buildTraceMatrix(dir, { milestone: "M1" });
  const byReq = Object.fromEntries(res.requirements.map((r) => [r.id, r]));

  assert.equal(byReq["REQ-01"].description, "Table checkout description", "table-formatted brief description must be preserved");
  assert.equal(byReq["REQ-01"].commits.length, 1, "feat(S1.1)!: breaking commit must be matched");
  assert.equal(byReq["REQ-01"].status, "unverified_done", "later failed run must clear earlier passed status");
  assert.equal(byReq["REQ-02"].status, "verified", "later passing run with undefined holdoutPassed must clear old holdoutPassed=false");
  assert.match(res.markdown, /\|\s*REQ-02\s*\|[^|]*\|[^|]*\|[^|]*\|\s*loop run passed\s*\|\s*verified\s*\|/, "loop-verified requirement must render 'loop run passed' instead of 'none'");
  assert.ok(!JSON.stringify(res).includes("TOP_SECRET_SYMPTOM_99"), "holdout symptomOnFail must NEVER leak through telemetry.recurringGuards");
});
