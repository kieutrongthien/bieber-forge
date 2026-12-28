// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { apply, project, put, run, temp } from "./helpers.mjs";
import { holdoutDir, locate } from "../templates/hooks/forge-common.mjs";

const runHoldout = (dir, args = [], env = {}) =>
  run(dir, path.join(dir, ".claude/hooks/forge-holdout.mjs"), args, { env });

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

  // --reveal exposes raw failure output for human PO debugging.
  const revealed = runHoldout(dir, ["--slice", "S1.1", "--reveal", "--json"], { BIEBER_FORGE_HOLDOUT_HOME: holdoutHome });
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
