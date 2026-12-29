// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { analyzeLoopRuns } from "../scripts/loop-report.mjs";
import { project, put } from "./helpers.mjs";

test("loop-report computes First-Pass Yield, costs, failovers, gate breakdown, and recurring guard suggestions", () => {
  const dir = project({ "a.js": "1\n" });
  const logDir = path.join(dir, ".git", "forge", "loop-runs");
  fs.mkdirSync(logDir, { recursive: true });

  fs.writeFileSync(path.join(logDir, "2026-12-28T10-00-00-000Z.json"), JSON.stringify({
    outcome: "milestone_demo",
    milestone: "M1",
    spent: 1.5,
    runs: [
      { milestone: "M1", slice: "S1.1", attempt: 1, usd: 0.5, seconds: 10, runtime: "claude", checkPassed: true, archPassed: true, holdoutPassed: true },
      { milestone: "M1", slice: "S1.2", attempt: 1, usd: 0.4, seconds: 8, runtime: "codex", failoverFrom: "claude", failoverTo: "codex", checkPassed: true, archPassed: false, archViolations: ["[layer-violation] src/domain/a.js imports src/infra/b.js"] },
      { milestone: "M1", slice: "S1.2", attempt: 2, usd: 0.6, seconds: 12, runtime: "claude", checkPassed: true, archPassed: true, holdoutPassed: true, reviewReady: true },
    ],
  }));

  fs.writeFileSync(path.join(logDir, "2026-12-28T11-00-00-000Z.json"), JSON.stringify({
    outcome: "blocked",
    milestone: "M2",
    spent: 0.9,
    runs: [
      { milestone: "M2", slice: "S2.1", attempt: 1, usd: 0.4, seconds: 9, runtime: "claude", checkPassed: true, archPassed: false, archViolations: ["[layer-violation] src/domain/c.js imports src/infra/d.js"] },
      { milestone: "M2", slice: "S2.1", attempt: 2, usd: 0.5, seconds: 11, runtime: "claude", checkPassed: true, archPassed: true, holdoutPassed: false, holdoutSymptoms: ["H-01 (REQ-02): Duplicate charge allowed"] },
    ],
  }));

  // Also add one corrupted JSON file to prove graceful resilience.
  fs.writeFileSync(path.join(logDir, "2026-12-28T12-00-00-000Z.json"), "{corrupted-json");

  const report = analyzeLoopRuns(dir, { all: true });
  assert.equal(report.runsAnalyzed, 2);
  assert.equal(report.corruptedLogs, 1);
  assert.equal(report.slicesAttempted, 3);
  assert.equal(report.slicesFirstPass, 1);
  assert.equal(report.firstPassYield, 33);
  assert.equal(Number(report.totalUsd.toFixed(2)), 2.4);
  assert.equal(report.failovers, 1);
  assert.equal(report.gateFailures.arch, 2);
  assert.equal(report.gateFailures.holdout, 1);
  assert.equal(report.gateFailures.blocked, 1);
  assert.ok(report.recurringGuards.some((g) => g.source === "arch" && g.count >= 2), "must surface recurring arch violations as learn guard candidates");
});

test("loop-report survives missing loop-runs directory with zero runs", () => {
  const dir = project({ "a.js": "1\n" });
  const report = analyzeLoopRuns(dir);
  assert.equal(report.runsAnalyzed, 0);
  assert.equal(report.corruptedLogs, 0);
  assert.equal(report.firstPassYield, 0);
});

test("loop-report review regressions: blocked attempt 1 is NOT counted as first-pass, and malformed symptom arrays never crash (I5)", () => {
  const dir = project({ "a.js": "1\n" });
  const logDir = path.join(dir, ".git", "forge", "loop-runs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(path.join(logDir, "2026-12-28T13-00-00-000Z.json"), JSON.stringify({
    outcome: "blocked",
    milestone: "M1",
    spent: 0.5,
    runs: [
      // Attempt 1 declared State: blocked -> passed: false (no gatePassed === false flags)
      { milestone: "M1", slice: "S1.1", attempt: 1, usd: 0.2, seconds: 2, error: null, passed: false },
      // Malformed non-array archViolations & null element inside holdoutSymptoms must not crash
      { milestone: "M1", slice: "S1.2", attempt: 1, usd: 0.3, seconds: 3, archPassed: false, archViolations: 123, holdoutPassed: false, holdoutSymptoms: [null] },
    ],
  }));

  const report = analyzeLoopRuns(dir, { all: true });
  assert.equal(report.slicesAttempted, 2);
  assert.equal(report.slicesFirstPass, 0, "blocked slice on attempt 1 must NOT count as first-pass success");
  assert.equal(report.firstPassYield, 0);
});

test("loop-report v0.7 gates: counts testIntegrity, ui, and postMerge failures and surfaces recurring guard candidates", () => {
  const dir = project({ "a.js": "1\n" });
  const logDir = path.join(dir, ".git", "forge", "loop-runs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(path.join(logDir, "2026-12-29T01-00-00-000Z.json"), JSON.stringify({
    outcome: "milestone_demo",
    milestone: "M1",
    spent: 1.0,
    runs: [
      { milestone: "M1", slice: "S1.1", attempt: 1, usd: 0.2, seconds: 2, testIntegrityPassed: false, testIntegrityViolations: ["[test-skip-added] tests/a.test.js:2"], passed: false },
      { milestone: "M1", slice: "S1.1", attempt: 2, usd: 0.2, seconds: 2, testIntegrityPassed: false, testIntegrityViolations: ["[test-skip-added] tests/b.test.js:5"], passed: false },
      { milestone: "M1", slice: "S1.2", attempt: 1, usd: 0.2, seconds: 2, uiPassed: false, uiViolations: ["[ui-raw-color] src/a.css:1"], postMergeFailed: true, passed: false },
      { milestone: "M1", slice: "S1.2", attempt: 2, usd: 0.2, seconds: 2, uiPassed: false, uiViolations: ["[ui-raw-color] src/b.css:3"], passed: false },
      { milestone: "M1", slice: "S1.2", attempt: 3, usd: 0.2, seconds: 2, uiPassed: true, testIntegrityPassed: true, passed: true },
    ],
  }));

  const report = analyzeLoopRuns(dir, { all: true });
  assert.equal(report.gateFailures.testIntegrity, 2);
  assert.equal(report.gateFailures.ui, 2);
  assert.equal(report.gateFailures.postMerge, 1);
  assert.ok(report.recurringGuards.some((g) => g.source === "testIntegrity" && g.pattern === "test-skip-added" && g.count === 2), JSON.stringify(report.recurringGuards));
  assert.ok(report.recurringGuards.some((g) => g.source === "ui" && g.pattern === "ui-raw-color" && g.count === 2), JSON.stringify(report.recurringGuards));
});

test("loop-report review regressions: aborted siblings do not distort error count or First-Pass Yield, and path-lease failures are counted (I10)", () => {
  const dir = project({ "a.js": "1\n" });
  const logDir = path.join(dir, ".git", "forge", "loop-runs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(path.join(logDir, "2026-12-29T02-00-00-000Z.json"), JSON.stringify({
    outcome: "blocked",
    milestone: "M1",
    spent: 0.5,
    runs: [
      { milestone: "M1", slice: "S1.1", attempt: 1, usd: 0.2, seconds: 2, checkPassed: true, passed: true },
      { milestone: "M1", slice: "S1.2", attempt: 1, usd: 0.1, seconds: 1, leasePassed: false, leaseViolations: ["src/other/x.js"], passed: false },
      { milestone: "M1", slice: "S1.2", attempt: 2, usd: 0.1, seconds: 1, leasePassed: false, leaseViolations: ["src/other/y.js"], passed: false },
      { milestone: "M1", slice: "S1.3", attempt: 1, usd: 0.1, seconds: 1, aborted: true, error: "aborted", passed: false },
    ],
  }));

  const report = analyzeLoopRuns(dir, { all: true });
  assert.equal(report.slicesAttempted, 2, "aborted sibling S1.3 must not inflate slicesAttempted");
  assert.equal(report.gateFailures.error, 0, "aborted sibling must not increment gateFailures.error");
  assert.equal(report.gateFailures.lease, 2, "path-lease violations must increment gateFailures.lease");
  assert.ok(report.recurringGuards.some((g) => g.source === "lease" && g.count === 2), JSON.stringify(report.recurringGuards));
});

test("loop-report v0.8: tracks escalations and per-runtime:model spend breakdown in byModel", () => {
  const dir = project({ "a.js": "1\n" });
  const logDir = path.join(dir, ".git", "forge", "loop-runs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(path.join(logDir, "2026-12-29T03-00-00-000Z.json"), JSON.stringify({
    outcome: "milestone_demo",
    milestone: "M1",
    spent: 0.85,
    runs: [
      { milestone: "M1", slice: "S1.1", attempt: 1, runtime: "claude", model: "haiku", usd: 0.05, seconds: 1, checkPassed: false, passed: false },
      { milestone: "M1", slice: "S1.1", attempt: 2, runtime: "claude", model: "opus", escalated: true, usd: 0.5, seconds: 3, checkPassed: true, passed: true },
      { milestone: "M1", slice: "S1.2", attempt: 1, runtime: "gemini", model: "pro", usd: 0, seconds: 2, checkPassed: true, passed: true },
    ],
  }));

  const report = analyzeLoopRuns(dir, { all: true });
  assert.equal(report.escalations, 1);
  assert.deepEqual(report.byModel["claude:haiku"], { attempts: 1, usd: 0.05 });
  assert.deepEqual(report.byModel["claude:opus"], { attempts: 1, usd: 0.5 });
  assert.deepEqual(report.byModel["gemini:pro"], { attempts: 1, usd: 0 });
});
