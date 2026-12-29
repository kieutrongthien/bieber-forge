// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { apply, project, put, ROOT, run, script, temp } from "./helpers.mjs";
import { holdoutDir, locate } from "../templates/hooks/forge-common.mjs";

const runHoldout = (dir, args = [], env = {}) =>
  run(dir, path.join(dir, ".claude/hooks/forge-holdout.mjs"), args, { env });
const runAdmin = (dir, args = [], env = {}) =>
  run(ROOT, script("holdout-admin.mjs"), ["--dir", dir, ...args], { env });

test("forge-holdout runs external scenarios, passes when green, and returns ONLY symptomOnFail on failure without leaking stderr/paths", () => {
  const holdoutHome = temp("holdout-home");
  const dir = project({ "app.js": "export const ok = false;\n" });
  apply(dir, "--mode", "shared", "--check", "true", "--holdout", "external");
  const prev = process.env.BIEBER_FORGE_HOLDOUT_HOME;
  process.env.BIEBER_FORGE_HOLDOUT_HOME = holdoutHome;
  const hDir = holdoutDir(dir, locate(dir), { holdout: { mode: "external" } });
  if (prev === undefined) delete process.env.BIEBER_FORGE_HOLDOUT_HOME; else process.env.BIEBER_FORGE_HOLDOUT_HOME = prev;

  put(hDir, {
    "check.mjs": 'console.log("SECRET_ASSERTION_CODE_LINE_42"); console.error("SECRET_STDERR_PATH_" + process.env.FORGE_HOLDOUT_DIR); process.exit(1);\n',
    "manifest.json": JSON.stringify({
      version: 1,
      scenarios: [
        {
          id: "H-01",
          req: "REQ-02",
          slice: "S1.1",
          milestone: "M1",
          command: 'node "$FORGE_HOLDOUT_DIR/check.mjs"',
          windows: 'node "%FORGE_HOLDOUT_DIR%\\check.mjs"',
          symptomOnFail: "Overlapping booking was not rejected",
          timeoutSeconds: 30,
        },
      ],
    }),
  });

  const blind = runHoldout(dir, ["--slice", "S1.1", "--json"], { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome });
  assert.equal(blind.code, 2, blind.err);
  const data = blind.json();
  assert.equal(data.status, "fail");
  assert.equal(data.failed, 1);
  assert.equal(data.results[0].id, "H-01");
  assert.equal(data.results[0].req, "REQ-02");
  assert.equal(data.results[0].symptom, "Overlapping booking was not rejected");
  assert.doesNotMatch(blind.out + blind.err, /SECRET_ASSERTION_CODE_LINE_42/, "blind mode must NEVER leak stdout");
  assert.doesNotMatch(blind.out + blind.err, /SECRET_STDERR_PATH/, "blind mode must NEVER leak stderr");
  assert.doesNotMatch(blind.out + blind.err, /check\.mjs/, "blind mode must NEVER leak scenario script names");

  // Installed project hook MUST reject --reveal and --print-dir so agents cannot leak output or paths.
  const deniedReveal = runHoldout(dir, ["--slice", "S1.1", "--reveal", "--json"], { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome });
  assert.notEqual(deniedReveal.code, 0, "installed forge-holdout.mjs must reject --reveal");
  assert.doesNotMatch(deniedReveal.out + deniedReveal.err, /SECRET_ASSERTION_CODE_LINE_42/);
  const deniedDir = runHoldout(dir, ["--print-dir"], { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome });
  assert.notEqual(deniedDir.code, 0, "installed forge-holdout.mjs must reject --print-dir");
  assert.doesNotMatch(deniedDir.out + deniedDir.err, new RegExp(holdoutHome.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

  // Plugin-side PO admin utility exposes raw failure output for human PO debugging.
  const revealed = runAdmin(dir, ["--slice", "S1.1", "--json"], { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome });
  assert.equal(revealed.code, 2);
  assert.match(revealed.json().results[0].output, /SECRET_ASSERTION_CODE_LINE_42/);
});

test("forge-holdout supports repo mode (.forge-holdouts) and filters by --slice and --milestone", () => {
  const dir = project({ "a.js": "1\n" });
  apply(dir, "--mode", "shared", "--check", "true", "--holdout-dir", ".forge-holdouts");
  put(dir, {
    ".forge-holdouts/manifest.json": JSON.stringify({
      version: 1,
      scenarios: [
        { id: "H-01", req: "REQ-01", slice: "S1.1", milestone: "M1", command: "node -e \"process.exit(0)\"", symptomOnFail: "S1.1 failed" },
        { id: "H-02", req: "REQ-02", slice: "S1.2", milestone: "M1", command: "node -e \"process.exit(1)\"", symptomOnFail: "S1.2 failed" },
      ],
    }),
  });

  const s1 = runHoldout(dir, ["--slice", "S1.1", "--json"]);
  assert.equal(s1.code, 0, s1.err);
  assert.equal(s1.json().status, "pass");
  assert.equal(s1.json().total, 1);

  const m1 = runHoldout(dir, ["--milestone", "M1", "--json"]);
  assert.equal(m1.code, 2);
  assert.equal(m1.json().passed, 1);
  assert.equal(m1.json().failed, 1);
});

test("forge-holdout returns status empty (exit 0) when missing and exit 1 on invalid manifest.json", () => {
  const holdoutHome = temp("holdout-empty");
  const dir = project({ "a.js": "1\n" });
  apply(dir, "--mode", "shared", "--check", "true", "--holdout", "external");
  const empty = runHoldout(dir, ["--all", "--json"], { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome });
  assert.equal(empty.code, 0, empty.err);
  assert.equal(empty.json().status, "empty");

  apply(dir, "--mode", "shared", "--holdout-dir", ".forge-holdouts");
  put(dir, { ".forge-holdouts/manifest.json": "{broken" });
  const bad = runHoldout(dir, ["--all", "--json"]);
  assert.equal(bad.code, 1);
});

test("forge-holdout ignores foreign CLAUDE_PROJECT_DIR, rejects --print-dir (delegating to holdout-admin), runs unscoped scenarios, and flags bad forge.json (C2, I9, I10)", () => {
  const holdoutHome = temp("holdout-c2");
  const otherRepo = project({ "other.js": "1\n" });
  const dir = project({ "a.js": "1\n" });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", ".forge-holdouts");
  put(dir, {
    ".forge-holdouts/manifest.json": JSON.stringify({
      version: 1,
      scenarios: [
        { id: "H-UNSCOPED", req: "REQ-01", command: "node -e \"process.exit(1)\"", symptomOnFail: "Global invariant failed" },
      ],
    }),
  });

  // Foreign CLAUDE_PROJECT_DIR pointing at another repo must NOT silently skip this repo's holdout.
  const foreign = runHoldout(dir, ["--slice", "S1.1", "--json"], {
    BIEBER_FORGE_HOLDOUT_HOME: holdoutHome,
    CLAUDE_PROJECT_DIR: otherRepo,
  });
  assert.equal(foreign.code, 2, "must run target repo holdout even when foreign CLAUDE_PROJECT_DIR is set");
  assert.equal(foreign.json().results[0].id, "H-UNSCOPED");

  // Installed hook rejects --print-dir; plugin-side holdout-admin.mjs prints the resolved holdout directory for PO authoring.
  const printBlind = runHoldout(dir, ["--print-dir"], { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome });
  assert.equal(printBlind.code, 1);
  const printReveal = runAdmin(dir, ["--print-dir"], { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome });
  assert.equal(printReveal.code, 0, printReveal.err);
  assert.equal(printReveal.out.trim(), path.join(dir, ".forge-holdouts"));

  // Unreadable manifest (directory named manifest.json -> EISDIR) must NOT leak its path in blind mode.
  const dir2 = project({ "a.js": "1\n" });
  apply(dir2, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", ".forge-holdouts");
  fs.mkdirSync(path.join(dir2, ".forge-holdouts", "manifest.json"), { recursive: true });
  const eisdir = runHoldout(dir2, ["--all", "--json"]);
  assert.equal(eisdir.code, 1);
  assert.doesNotMatch(eisdir.out + eisdir.err, /\.forge-holdouts/, "blind error must not leak holdout path");

  // Corrupted forge.json must fail loudly (exit 1), never silently return status empty.
  const badCfg = project({ "a.js": "1\n" });
  apply(badCfg, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", ".forge-holdouts");
  put(badCfg, { ".claude/forge.json": "{broken-json" });
  const badRes = runHoldout(badCfg, ["--all", "--json"]);
  assert.equal(badRes.code, 1);
});

test("forge-holdout isolates foreign forge.local.json and monorepo sibling CLAUDE_PROJECT_DIR (#6)", () => {
  // #6A: Foreign CLAUDE_PROJECT_DIR with forge.local.json { holdout: false } must NOT disable target repo's holdout.
  const foreign = project({ "other.js": "1\n", ".claude/forge.local.json": JSON.stringify({ holdout: false }) });
  const target = project({ "a.js": "1\n" });
  apply(target, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", ".forge-holdouts");
  put(target, {
    ".forge-holdouts/manifest.json": JSON.stringify({
      version: 1,
      scenarios: [{ id: "H-ISO", req: "REQ-01", slice: "S1.1", command: "node -e \"process.exit(1)\"", symptomOnFail: "Isolated fail" }],
    }),
  });
  const rA = runHoldout(target, ["--slice", "S1.1", "--json"], { CLAUDE_PROJECT_DIR: foreign });
  assert.equal(rA.code, 2, "foreign forge.local.json must NOT leak into target readConfig()");

  // #6B: Monorepo siblings app-a and app-b must NOT cross-route when CLAUDE_PROJECT_DIR points to app-a.
  const mono = project({ "app-a/a.js": "1\n", "app-b/b.js": "1\n" });
  const appA = path.join(mono, "app-a");
  const appB = path.join(mono, "app-b");
  apply(appA, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", ".forge-holdouts");
  apply(appB, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", ".forge-holdouts");
  put(appA, {
    ".forge-holdouts/manifest.json": JSON.stringify({
      version: 1,
      scenarios: [{ id: "H-A", req: "REQ-01", slice: "S1.1", command: "node -e \"process.exit(0)\"", symptomOnFail: "A" }],
    }),
  });
  put(appB, {
    ".forge-holdouts/manifest.json": JSON.stringify({
      version: 1,
      scenarios: [{ id: "H-B", req: "REQ-01", slice: "S1.1", command: "node -e \"process.exit(1)\"", symptomOnFail: "B failed" }],
    }),
  });
  const rB = runHoldout(appB, ["--slice", "S1.1", "--json"], { CLAUDE_PROJECT_DIR: appA });
  assert.equal(rB.code, 2, "app-b holdout must run app-b manifest even when CLAUDE_PROJECT_DIR=app-a");
  assert.equal(rB.json().results[0].id, "H-B");
});

test("forge-holdout --all skips malformed null entries cleanly and caps revealed output tail (Task 6)", () => {
  const dir = project({ "a.js": "1\n" });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", ".forge-holdouts");
  put(dir, {
    ".forge-holdouts/manifest.json": JSON.stringify({
      version: 1,
      scenarios: [null, { id: "H-1", req: "REQ-01", command: "node -e \"console.log('X'.repeat(9000)); process.exit(1)\"", symptomOnFail: "Too big" }],
    }),
  });
  const res = runAdmin(dir, ["--all", "--json"]);
  assert.equal(res.code, 2, res.err);
  const data = res.json();
  assert.equal(data.total, 1);
  assert.ok(data.results[0].output.length <= 4000);
});

test("forge-holdout supports --dir when invoked directly from plugin templates against another repo", () => {
  const dir = project({ "a.js": "1\n" });
  const other = project({ "b.js": "1\n" });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", ".forge-holdouts");
  put(dir, {
    ".forge-holdouts/manifest.json": JSON.stringify({
      version: 1,
      scenarios: [{ id: "H-DIR", req: "REQ-01", command: "node -e \"process.exit(1)\"", symptomOnFail: "Dir flag worked" }],
    }),
  });
  const pluginScript = path.resolve("templates/hooks/forge-holdout.mjs");
  const res = run(other, pluginScript, ["--dir", dir, "--all", "--json"], { env: { CLAUDE_PROJECT_DIR: other } });
  assert.equal(res.code, 2, res.err);
  assert.equal(res.json().results[0].id, "H-DIR");
});
