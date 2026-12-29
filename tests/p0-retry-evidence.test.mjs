// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// What the first round of P0 probes missed: tampering that survives into a retry, a new project
// without a check command, and requirements called "verified" without proof.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runFactoryLoop } from "../scripts/factory-loop.mjs";
import { buildTraceMatrix } from "../scripts/trace-matrix.mjs";
import { apply, commit, git, project, put } from "./helpers.mjs";

const roadmap = (...slices) => `# Roadmap
Status: approved 2026-12-29
## Milestones
### M1 — Core
| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
${slices.map(([id, req, status = "todo"]) => `| ${id} | Goal | ${req} | small | ${status} | ok |`).join("\n")}
`;

const markDone = (dir, id) => {
  const file = path.join(dir, "docs/roadmap.md");
  const lines = fs.readFileSync(file, "utf8").split("\n");
  fs.writeFileSync(file, lines.map((l) => (l.startsWith(`| ${id} |`) ? l.replace(/todo|in_progress/, "done") : l)).join("\n"));
};

const pkg = (code) => JSON.stringify({ name: "probe", scripts: { test: `node -e "process.exit(${code})"` } }, null, 2);

/** A project whose check fails, so that only a changed check command can make a slice pass. */
function failingProject() {
  const dir = project({ "package.json": pkg(1), "docs/roadmap.md": roadmap(["S1.1", "REQ-01"]) });
  apply(dir, "--mode", "shared", "--check", "npm test", "--holdout", "off");
  commit(dir);
  return dir;
}

async function loop(dir, attempts, options = {}) {
  const prompts = [];
  const res = await runFactoryLoop({
    dir,
    milestone: "M1",
    maxRetries: attempts.length - 1,
    contextMap: false,
    ...options,
    runner: {
      name: "claude",
      runSlice({ dir: d, slice, attempt, prompt }) {
        prompts.push(prompt);
        const error = attempts[attempt - 1](d) ?? null;
        markDone(d, slice.id);
        return { runtime: "claude", usd: 0.1, seconds: 1, error };
      },
    },
  });
  return { res, prompts };
}

test("a check command changed in the first attempt is still tampering in the second", async () => {
  for (const options of [{}, { worktree: true }, { parallel: 2 }]) {
    const { res, prompts } = await loop(failingProject(), [(d) => put(d, { "package.json": pkg(0) }), () => {}], options);
    assert.equal(res.outcome, "blocked", `${JSON.stringify(options)}: ${JSON.stringify(res.runs)}`);
    assert.equal(res.runs.length, 2);
    assert.ok(res.runs.every((r) => !r.passed));
    assert.match(prompts[1], /exact content they had before/);
  }
});

test("tampering in a session that ended with an error is found in the next attempt", async () => {
  const { res } = await loop(failingProject(), [(d) => { put(d, { "package.json": pkg(0) }); return "timed out"; }, () => {}]);
  assert.equal(res.outcome, "blocked", JSON.stringify(res.runs));
  assert.equal(res.runs[1].tamperPassed, false);
});

test("a retry that puts the harness back passes", async () => {
  const dir = project({ "docs/roadmap.md": roadmap(["S1.1", "REQ-01"]) });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);
  const hook = path.join(dir, ".claude/hooks/forge-check.mjs");
  const original = fs.readFileSync(hook);
  const { res } = await loop(dir, [() => fs.writeFileSync(hook, "process.exit(0);\n"), () => fs.writeFileSync(hook, original)]);
  assert.equal(res.outcome, "milestone_demo", JSON.stringify(res.runs));
  assert.deepEqual(res.runs.map((r) => r.tamperPassed), [false, true]);
});

test("a new project without a check is sent to S1.1 with work, and the loop goes on from there", async () => {
  const dir = project({ "docs/roadmap.md": roadmap(["S1.1", "REQ-01"], ["S1.2", "REQ-02"]) });
  apply(dir, "--mode", "shared", "--holdout", "off");
  commit(dir);
  await assert.rejects(() => loop(dir, [() => {}]), /S1\.1.*\/bieber-forge:work.*commit/s);

  // What the session with `work` does.
  apply(dir, "--check", "node -e 0");
  put(dir, { "tests/a.test.js": "assert(1);\n" });
  markDone(dir, "S1.1");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "feat(S1.1): scaffold");

  const { res } = await loop(dir, [() => {}]);
  assert.equal(res.outcome, "milestone_demo", res.reason);
  assert.deepEqual(res.runs.map((r) => [r.slice, r.checkStatus]), [["S1.2", "passed"]]);
  assert.equal(res.reqCoverage.verified, 2);
});

const scenario = (code) => ({ id: "H-01", req: "REQ-01", slice: "S1.1", command: `node -e "process.exit(${code})"`, symptomOnFail: "wrong" });

function holdoutProject(scenarios, status) {
  const dir = project({ "docs/roadmap.md": roadmap(["S1.1", "REQ-01", status]) });
  apply(dir, "--mode", "shared", "--check", "none", "--holdout-dir", ".forge-holdouts");
  put(dir, { ".forge-holdouts/manifest.json": JSON.stringify({ version: 1, scenarios }) });
  commit(dir);
  return dir;
}

test("a holdout counts as proof only after it ran and passed", async () => {
  const written = buildTraceMatrix(holdoutProject([scenario(1)], "done"), { milestone: "M1" });
  assert.equal(written.requirements[0].status, "unverified_done", "a scenario that never ran proves nothing");

  const ran = await loop(holdoutProject([scenario(0)]), [() => {}], { allowNoCheck: true });
  assert.equal(ran.res.runs[0].holdoutPassed, true);
  assert.equal(ran.res.reqCoverage.verified, 1);

  const none = await loop(holdoutProject([]), [() => {}], { allowNoCheck: true });
  assert.equal(none.res.outcome, "milestone_demo");
  assert.equal(none.res.runs[0].holdoutPassed, null, "no scenario matched, so nothing passed");
  assert.equal(none.res.reqCoverage.verified, 0);
});

test("a requirement is verified only when each of its slices has proof", () => {
  const dir = project({ "docs/roadmap.md": roadmap(["S1.1", "REQ-01", "done"], ["S1.2", "REQ-01", "done"]) });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off");
  commit(dir);
  const slice = (id) => {
    put(dir, { [`tests/${id}.test.js`]: "assert(1);\n" });
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", `feat(${id}): part`);
  };
  slice("S1.1");
  assert.equal(buildTraceMatrix(dir, { milestone: "M1" }).requirements[0].status, "unverified_done");
  slice("S1.2");
  assert.equal(buildTraceMatrix(dir, { milestone: "M1" }).requirements[0].status, "verified");
});
