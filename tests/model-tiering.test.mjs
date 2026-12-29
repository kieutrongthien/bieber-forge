// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runFactoryLoop, selectSliceModel } from "../scripts/factory-loop.mjs";
import { analyzeLoopRuns } from "../scripts/loop-report.mjs";
import { removeLoopWorktree } from "../scripts/worktree-lib.mjs";
import { apply, commit, project, put } from "./helpers.mjs";

test("selectSliceModel routes small/medium/large slices and escalates on attempt >= 2", () => {
  const opts = { modelSmall: "haiku", model: "sonnet", modelLarge: "opus", escalateModel: "opus" };
  assert.deepEqual(selectSliceModel({ risk: "small" }, 1, opts), { model: "haiku", escalated: false });
  assert.deepEqual(selectSliceModel({ risk: "medium" }, 1, opts), { model: "sonnet", escalated: false });
  assert.deepEqual(selectSliceModel({ risk: "large" }, 1, opts), { model: "opus", escalated: false });
  assert.deepEqual(selectSliceModel({ risk: "small" }, 2, opts), { model: "opus", escalated: true });
  assert.deepEqual(selectSliceModel({ risk: "medium" }, 2, { model: "sonnet", escalateModel: null }), { model: "sonnet", escalated: false });
});

test("factory-loop routes tiered models, escalates on retry, injects blast-radius contextMap, and auto-generates PO demoBundle at milestone_demo", async () => {
  const dir = project({
    "docs/project-brief.md": "# Brief\nStatus: confirmed 2026-12-29\n- REQ-01: Money math\n- REQ-02: Checkout\n",
    "src/core/money.js": "export function addCents(a, b) { return a + b; }\n",
    "src/api/checkout.js": 'import { addCents } from "../core/money.js";\nexport function checkout() { return addCents(1, 2); }\n',
    "docs/roadmap.md": `# Roadmap
Status: approved 2026-12-29

## Milestones

### M1 — Core

| Slice | Goal | Requirements | Paths | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- | --- |
| S1.1 | Small money tweak | REQ-01 | src/core/** | small | todo | Math green |
| S1.2 | Large checkout | REQ-02 | src/api/** | large | todo | Checkout works |
`,
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);

  const seen = [];
  let revContextMap = "";
  let s11Tries = 0;

  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    modelSmall: "haiku",
    model: "sonnet",
    modelLarge: "opus",
    escalateModel: "opus",
    maxRetries: 1,
    runner: {
      name: "claude",
      runSlice({ slice, prompt, model }) {
        seen.push({ slice: slice.id, model, hasMap: prompt.includes("Codebase Blast-Radius Map") && prompt.includes("src/api/checkout.js") });
        if (slice.id === "S1.1") {
          s11Tries++;
          if (s11Tries === 1) return { runtime: "claude", model, usd: 0.05, seconds: 1, error: "transient failure" };
          put(dir, { "src/core/money.js": "export function addCents(a, b) { return a + b; }\nexport const CUR = 'USD';\n" });
        } else {
          put(dir, { "src/api/checkout.js": 'import { addCents } from "../core/money.js";\nexport function checkout() { return addCents(2, 3); }\n' });
        }
        const rd = path.join(dir, "docs/roadmap.md");
        fs.writeFileSync(rd, fs.readFileSync(rd, "utf8").replace(new RegExp(`(\\|\\s*${slice.id}\\b[^\\n]*\\|\\s*)(?:todo|in_progress)(\\s*\\|)`), "$1done$2"));
        return { runtime: "claude", model, usd: model === "opus" ? 0.4 : 0.05, seconds: 2, error: null };
      },
      runReviewer({ contextMap }) {
        revContextMap = contextMap || "";
        return { runtime: "claude", model: "opus", ready: true, findings: "", usd: 0.2, seconds: 1, error: null };
      },
    },
  });

  assert.equal(res.outcome, "milestone_demo", JSON.stringify(res));
  assert.equal(seen[0].slice, "S1.1");
  assert.equal(seen[0].model, "haiku", "attempt 1 of small slice must use modelSmall");
  assert.equal(seen[0].hasMap, true, "worker prompt must include blast-radius map showing inbound caller src/api/checkout.js");
  assert.equal(seen[1].model, "opus", "attempt 2 of S1.1 must escalate to escalateModel");
  assert.equal(seen[2].slice, "S1.2");
  assert.equal(seen[2].model, "opus", "large slice S1.2 must use modelLarge");
  assert.match(revContextMap, /src\/api\/checkout\.js/, "reviewer must receive blast-radius contextMap");
  assert.ok(res.demoBundle && fs.existsSync(res.demoBundle), "milestone_demo must auto-write PO demo bundle");

  const report = analyzeLoopRuns(dir, { all: true });
  assert.equal(report.escalations, 1);
  assert.ok(report.byModel["claude:haiku"]?.attempts === 1, JSON.stringify(report.byModel));
  assert.ok(report.byModel["claude:opus"]?.attempts === 2, JSON.stringify(report.byModel));
});

test("factory-loop parallel mode wires model tiering, contextMap opt-out, and auto PO demoBundle", async () => {
  const dir = project({
    "docs/project-brief.md": "# Brief\nStatus: confirmed\n- REQ-01: API\n- REQ-02: UI\n",
    "docs/roadmap.md": `# Roadmap
Status: approved 2026-12-29
## Milestones
### M1 — Core
| Slice | Goal | Requirements | Depends | Paths | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1.1 | API | REQ-01 | - | src/api/** | small | todo | API ok |
| S1.2 | UI | REQ-02 | - | src/ui/** | medium | todo | UI ok |
`,
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);

  const modelsSeen = {};
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    parallel: 2,
    modelSmall: "haiku",
    model: "sonnet",
    contextMap: false,
    runner: {
      name: "claude",
      async runSlice({ dir: wtDir, slice, prompt, model }) {
        modelsSeen[slice.id] = model;
        assert.ok(!prompt.includes("Codebase Blast-Radius Map"), "contextMap: false must omit map");
        put(wtDir, { [`src/${slice.id === "S1.1" ? "api" : "ui"}/index.js`]: "export const ok = 1;\n" });
        return { runtime: "claude", model, usd: 0.1, seconds: 0.05, error: null };
      },
    },
  });

  try {
    assert.equal(res.outcome, "milestone_demo", JSON.stringify(res));
    assert.equal(modelsSeen["S1.1"], "haiku");
    assert.equal(modelsSeen["S1.2"], "sonnet");
    assert.ok(res.demoBundle && fs.existsSync(res.demoBundle), "parallel milestone_demo must auto-write PO demo bundle");
  } finally {
    if (res.worktreeDir) removeLoopWorktree(dir, res.worktreeDir, res.worktreeBranch);
  }
});
