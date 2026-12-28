// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { chainSpec, runChain } from "../evals/session-chain.mjs";
import { put, temp } from "./helpers.mjs";

test("session-chain: executes session 1 then session 2 in the same workspace and aggregates cost", () => {
  const caseDir = temp("chain-case");
  put(caseDir, {
    "session1.md": "Build part 1 and hand off.",
    "session2.md": "Resume from handoff and build part 2.",
  });

  const spec = chainSpec(caseDir);
  assert.equal(spec.session1, "Build part 1 and hand off.");
  assert.equal(spec.session2, "Resume from handoff and build part 2.");

  const seenWorkspaces = [];
  const res = runChain({
    caseDir,
    setup: (ws) => put(ws, { "seed.txt": "ok\n" }),
    runner: ({ session, workspace, prompt }) => {
      seenWorkspaces.push({ session, workspace, prompt });
      if (session === 1) {
        put(workspace, { ".claude/HANDOFF.md": "State: active\nSlice: S1\n", "part1.js": "export const a = 1;\n" });
        return { usd: 0.12, seconds: 10, turns: 3, error: null };
      }
      assert.ok(fs.existsSync(path.join(workspace, ".claude/HANDOFF.md")));
      assert.ok(fs.existsSync(path.join(workspace, "part1.js")));
      put(workspace, { "part2.js": "export const b = 2;\n" });
      return { usd: 0.08, seconds: 8, turns: 2, error: null };
    },
    verify: (ws) => ({
      part1: fs.existsSync(path.join(ws, "part1.js")),
      part2: fs.existsSync(path.join(ws, "part2.js")),
    }),
  });

  assert.equal(seenWorkspaces.length, 2);
  assert.equal(seenWorkspaces[0].workspace, seenWorkspaces[1].workspace);
  assert.equal(Math.round(res.usd * 100), 20);
  assert.equal(res.seconds, 18);
  assert.equal(res.score, 1);
  assert.deepEqual(res.checks, { part1: true, part2: true });
  assert.equal(fs.existsSync(seenWorkspaces[0].workspace), false, "temp workspace must be cleaned up");
});
