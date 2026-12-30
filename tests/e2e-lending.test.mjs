// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// What a medium project, built from init to release with headless Claude Code, found.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runFactoryLoop } from "../scripts/factory-loop.mjs";
import { buildTraceMatrix, hasSliceEvidence } from "../scripts/trace-matrix.mjs";
import { apply, commit, git, project, put, ROOT, run, script } from "./helpers.mjs";

const HEAD = "| Slice | Goal | Requirements | Risk | Status | Depends | Paths | PO Demo Criteria |\n| --- | --- | --- | --- | --- | --- | --- | --- |";
const row = (id, { req = "REQ-01", risk = "small", status = "todo", depends = "-" } = {}) =>
  `| ${id} | Goal of ${id} | ${req} | ${risk} | ${status} | ${depends} | ${id.replace(".", "_")}/** | Try ${id} |`;
const roadmap = (m1, m2 = []) => `# Roadmap\nStatus: approved 2026-12-30\n## Milestones\n### M1 — Core\n${HEAD}\n${m1.join("\n")}\n${m2.length ? `### M2 — More\n${HEAD}\n${m2.join("\n")}\n` : ""}`;

function app(map, ...args) {
  const dir = project({ "docs/roadmap.md": map, "docs/project-brief.md": "# Brief\n\n- **REQ-01** Lend a device\n- **REQ-02** List what is overdue\n" });
  apply(dir, "--mode", "shared", "--check", "node -e 0", ...(args.length ? args : ["--holdout", "off"]));
  commit(dir);
  return dir;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const handoff = (dir) => fs.readFileSync(path.join(dir, ".claude/HANDOFF.md"), "utf8");
const build = (d, slice) => put(d, { [`${slice.id.replace(".", "_")}/x.js`]: "1" });
const done = (usd = 0.1, text = "") => ({ runtime: "claude", usd, seconds: 1, text, error: null });

function loop(dir, runSlice, { runReviewer, ...options } = {}) {
  return runFactoryLoop({ dir, milestone: "M1", maxRetries: 0, contextMap: false, runner: { name: "claude", runSlice, ...(runReviewer ? { runReviewer } : {}) }, ...options });
}
const markDone = (dir, id) => {
  const file = path.join(dir, "docs/roadmap.md");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(new RegExp(`(\\| ${id} \\|[^\\n]*\\| )(todo|in_progress)( \\|)`), "$1done$3"));
};

// 1. What a worker or the reviewer could not check never reached the owner.

test("the demo bundle shows what the worker and the reviewer could not check", async () => {
  for (const mode of [{}, { parallel: 2 }]) {
    const prompts = [];
    const res = await loop(app(roadmap([row("S1.1", { risk: "large" })])), ({ dir, slice, prompt }) => {
      prompts.push(prompt);
      build(dir, slice);
      if (!mode.parallel) markDone(dir, slice.id);
      return done(0.1, "All done.\n\nFORGE-NOTE: Autostart was never run.\n- **FORGE-NOTE:** A stale form records the wrong person.\n");
    }, { ...mode, runReviewer: () => ({ ready: true, findings: "", summary: "No defect. Nobody tried it on a phone.", usd: 0.1, seconds: 1, error: null }) });
    assert.equal(res.outcome, "milestone_demo", JSON.stringify(res));
    assert.match(prompts[0], /FORGE-NOTE: /);
    const bundle = fs.readFileSync(res.demoBundle, "utf8");
    for (const said of ["Autostart was never run.", "A stale form records the wrong person.", "Nobody tried it on a phone."]) assert.ok(bundle.includes(said), `${said}\n${bundle}`);
    assert.doesNotMatch(bundle, /All done\./);
    assert.match(bundle, /Points reported by workers and reviewers: \*\*3\*\*/);
    assert.ok(bundle.indexOf("Autostart was never run") < bundle.indexOf("## Requirements Traceability"));
  }
});

test("a worker that writes no note lines is quoted, one that has nothing to say is not", async () => {
  const said = { "S1.1": `Works.\n\n**Not checked:** a real phone.\n${"x".repeat(5000)}`, "S1.2": "FORGE-NOTE: none" };
  const res = await loop(app(roadmap([row("S1.1"), row("S1.2"), row("S1.3", { status: "done" })])), ({ dir, slice }) => { build(dir, slice); return done(0.1, said[slice.id]); }, { parallel: 2 });
  const bundle = fs.readFileSync(res.demoBundle, "utf8");
  assert.match(bundle, /> \*\*Not checked:\*\* a real phone\./);
  assert.ok(bundle.length < 6000, "a long reply is cut");
  assert.match(bundle, /S1\.2: nothing reported/);
  assert.match(bundle, /S1\.3: built outside the loop/);
});

test("no note is dropped, and the report of a failed attempt is not shown for work done later by hand", async () => {
  const many = Array.from({ length: 20 }, (_, i) => `FORGE-NOTE: point ${i + 1}.`).join("\n");
  const res = await loop(app(roadmap([row("S1.1")])), ({ dir, slice }) => { build(dir, slice); return done(0.1, many); }, { parallel: 2 });
  assert.match(fs.readFileSync(res.demoBundle, "utf8"), /S1\.1: point 20\./);

  const dir = app(roadmap([row("S1.1")]));
  await loop(dir, () => done(0.1, "FORGE-BLOCKED: Which color?\nFORGE-NOTE: Nothing was built."));
  markDone(dir, "S1.1");
  const { markdown } = buildTraceMatrix(dir, { milestone: "M1" });
  assert.match(markdown, /S1\.1: built outside the loop/);
  assert.doesNotMatch(markdown, /Nothing was built/);
});

test("the reviewer's summary survives the verdict", async () => {
  const { parseReviewVerdict } = await import("../scripts/runner-adapters.mjs");
  assert.equal(parseReviewVerdict({ verdict: "ready", summary: "Phone not tried.", blockingFindings: [] }).summary, "Phone not tried.");
  assert.equal(parseReviewVerdict({ verdict: "not_ready", summary: "Bad.", blockingFindings: [] }).ready, false);
});

// 2. A requirement was "verified" while half of it was still to be built.

test("a requirement with a slice in another milestone is partial until that slice is done", () => {
  const map = (second) => roadmap([row("S1.1", { req: "REQ-02", status: "done" })], [row("S2.1", { req: "REQ-02", status: second })]);
  const dir = app(map("todo"), "--holdout-dir", ".forge-holdouts");
  put(dir, { ".forge-holdouts/manifest.json": JSON.stringify({ version: 1, scenarios: [{ id: "H-01", req: "REQ-02", slice: "S1.1", milestone: "M1" }, { id: "H-02", req: "REQ-02", slice: "S2.1", milestone: "M2" }] }) });
  const log = (name, outcome, milestone, slice) => put(dir, { [`.git/forge/loop-runs/${name}.json`]: JSON.stringify({ outcome, milestone, runs: [{ milestone, slice, attempt: 1, passed: true, checkPassed: true, holdoutPassed: true }] }) });
  log("001", "milestone_demo", "M1", "S1.1");

  const m1 = buildTraceMatrix(dir, { milestone: "M1" });
  const req = m1.requirements.find((r) => r.id === "REQ-02");
  assert.deepEqual([req.status, req.openSlices, m1.summary.verified, m1.summary.partial], ["partial", ["S2.1"], 0, 1]);
  assert.match(m1.markdown, /\| partial: S2\.1 is open \|/);
  assert.match(m1.markdown, /holdouts passed: H-01; holdouts not run: H-02/);

  put(dir, { "docs/roadmap.md": map("done") });
  log("002", "milestone_demo", "M2", "S2.1");
  const m2 = buildTraceMatrix(dir, { milestone: "M2" });
  assert.equal(m2.requirements.find((r) => r.id === "REQ-02").status, "verified");
  assert.doesNotMatch(m2.markdown, /not run/);
});

test("a passed scenario of one slice is no proof for another slice of the same requirement", () => {
  const holdouts = [{ id: "H-02", req: "REQ-02", slice: "S2.1" }];
  const loopSlice = { passed: false, checkPassed: false, holdoutPassed: true };
  assert.equal(hasSliceEvidence({ sliceId: "S1.1", reqs: ["REQ-02"], holdouts, loopSlice }), false);
  assert.equal(hasSliceEvidence({ sliceId: "S2.1", reqs: ["REQ-02"], holdouts, loopSlice }), true);
  assert.equal(hasSliceEvidence({ sliceId: "S1.1", reqs: ["REQ-02"], holdouts: [{ id: "H-03", req: "REQ-02", slice: null }], loopSlice }), true);
});

// 3. One blocked slice threw away the paid work of the slices beside it.

test("a blocked slice lets running slices finish, starts no new one, and keeps every question", async () => {
  const dir = app(roadmap([row("S1.1"), row("S1.2"), row("S1.3"), row("S1.4")]));
  const started = [];
  const play = (answers) => async ({ dir: d, slice, signal, prompt }) => {
    started.push([slice.id, prompt]);
    if (slice.id !== "S1.1") await sleep(1500);
    assert.equal(signal.aborted, false, `${slice.id} was stopped`);
    if (answers[slice.id]) return done(0.1, `FORGE-BLOCKED: ${answers[slice.id]}`);
    build(d, slice);
    return done(0.4);
  };
  const res = await loop(dir, play({ "S1.1": "Which color?", "S1.3": "Which size?" }), { parallel: 3, maxUsd: 6 });
  assert.deepEqual([res.outcome, res.slice, res.reason], ["blocked", "S1.1", "Which color?"]);
  assert.deepEqual(started.map(([id]) => id).sort(), ["S1.1", "S1.2", "S1.3"]);
  assert.equal(res.runs.find((r) => r.slice === "S1.2").passed, true, JSON.stringify(res.runs));
  assert.equal(git(dir, "show", `${res.worktreeBranch}:S1_2/x.js`), "1");
  assert.equal(Number(res.spent.toFixed(2)), 0.6);
  assert.deepEqual(res.alsoBlocked, [{ slice: "S1.3", reason: "Which size?" }]);
  assert.match(handoff(dir), /- Which color\?\n[\s\S]*- S1\.3: Which size\?/);

  started.length = 0;
  await loop(dir, play({}), { parallel: 3, maxUsd: 6 });
  const prompt = (id) => started.find(([s]) => s === id)[1];
  assert.match(prompt("S1.1"), /The last run stopped on this slice: "Which color\?"/);
  assert.match(prompt("S1.3"), /The last run stopped on this slice: "Which size\?"/);
});

test("the cost of a session that was stopped is reported as unknown", async () => {
  const res = await loop(app(roadmap([row("S1.1"), row("S1.2")])), async ({ slice, signal }) => {
    if (slice.id === "S1.1") { await sleep(300); throw new Error("git is gone"); }
    if (!signal.aborted) await new Promise((r) => signal.addEventListener("abort", r, { once: true }));
    return { runtime: "claude", usd: 0, seconds: 1, text: "", error: "aborted", aborted: true };
  }, { parallel: 2 });
  assert.equal(res.outcome, "blocked");
  assert.ok(res.warnings?.some((w) => /S1\.2 .*cost is not known/.test(w)), JSON.stringify(res.warnings));
});

// 4. AGENTS.md told every worker to run a gate that its permissions refused.

test("workers may run the gates that the project has switched on", async () => {
  for (const mode of [{}, { parallel: 2 }]) {
    for (const [config, wanted] of [[{ arch: { maxFileLines: 300 } }, ["arch"]], [{ ui: { noEmojiIcons: true } }, ["ui"]], [{}, []]]) {
      const dir = app(roadmap([row("S1.1")]));
      const file = path.join(dir, ".claude/forge.json");
      fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), ...config }));
      commit(dir);
      let tools;
      await loop(dir, ({ dir: d, slice, allowedTools }) => { tools = allowedTools; build(d, slice); return done(); }, mode);
      const gates = tools.filter((t) => t.includes(".claude/hooks/"));
      assert.deepEqual(gates, wanted.flatMap((g) => [`Bash(node .claude/hooks/forge-${g}.mjs)`, `PowerShell(node .claude/hooks/forge-${g}.mjs)`]));
    }
  }
});

// 5. --parallel 3 --max-usd 4 ran two slices and did not say why.

test("the default slice limit leaves money for every parallel slice", async () => {
  const caps = [];
  const res = await loop(app(roadmap([row("S1.1"), row("S1.2"), row("S1.3")])), async ({ dir, slice, maxUsd }) => { caps.push(maxUsd); await sleep(500); build(dir, slice); return done(); }, { parallel: 3, maxUsd: 4 });
  assert.equal(caps.length, 3);
  for (const c of caps) assert.ok(Math.abs(c - 4 / 3) < 0.01, JSON.stringify(caps));
  assert.equal(res.warnings, undefined);
  const serial = [];
  await loop(app(roadmap([row("S1.1")])), ({ dir, slice, maxUsd }) => { serial.push(maxUsd); build(dir, slice); return done(); }, { maxUsd: 10 });
  assert.deepEqual(serial, [3], "the serial default stays");
  const small = [];
  const tight = await loop(app(roadmap([row("S1.1"), row("S1.2")])), ({ dir, slice, maxUsd }) => { small.push(maxUsd); build(dir, slice); return done(); }, { parallel: 2, maxUsd: 0.3 });
  assert.deepEqual([small, tight.outcome], [[0.3], "budget_reached"], "no session starts on a share that is too small to finish");
});

test("limits that cannot pay all parallel slices are reported", async () => {
  const go = (sliceMaxUsd) => loop(app(roadmap([row("S1.1")])), ({ dir, slice }) => { build(dir, slice); return done(); }, { parallel: 3, maxUsd: 4, sliceMaxUsd });
  assert.match((await go(3)).warnings.join("\n"), /Only 2 of 3 slices can run at the same time.*--slice-max-usd/);
  assert.equal((await go(1.5)).warnings, undefined);
});

// 6. Headless sessions may not write below .claude/, so the handoff stayed out of date after a release.

const good = "# Handoff\n\nUpdated: 2026-12-30\nState: idle\n\n## Exact Next Step\n\n- none\n";

test("handoff.mjs puts a draft in place of the handoff and removes the draft", () => {
  const dir = project({ "a.js": "1" });
  put(dir, { "HANDOFF.draft.md": good, ".claude/HANDOFF.md": "# Handoff\n\nState: milestone_demo\n" });
  const r = run(dir, script("handoff.mjs"), ["--from", "HANDOFF.draft.md"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(handoff(dir), good);
  assert.equal(fs.existsSync(path.join(dir, "HANDOFF.draft.md")), false);
});

test("handoff.mjs refuses a draft that is no handoff and changes nothing", () => {
  const dir = project({ "a.js": "1" });
  const old = "# Handoff\n\nState: active\n";
  const cases = { "no state": "# Handoff\n", "unknown state": "State: finished\n", "open placeholder": `${good}- [FILL: x]\n`, "too long": good + "- x\n".repeat(80) };
  for (const [name, text] of Object.entries(cases)) {
    put(dir, { "HANDOFF.draft.md": text, ".claude/HANDOFF.md": old });
    const r = run(dir, script("handoff.mjs"), ["--from", "HANDOFF.draft.md"]);
    assert.equal(r.code, 1, name);
    assert.match(r.err, /^bieber-forge: the draft /, name);
    assert.deepEqual([handoff(dir), fs.existsSync(path.join(dir, "HANDOFF.draft.md"))], [old, true], name);
  }
  assert.equal(run(dir, script("handoff.mjs"), ["--from", "missing.md"]).code, 1);
  assert.equal(run(dir, script("handoff.mjs"), []).code, 1);
  put(dir, { ".claude/HANDOFF.md": good });
  assert.equal(run(dir, script("handoff.mjs"), ["--from", ".claude/HANDOFF.md"]).code, 1);
  assert.equal(handoff(dir), good, "the handoff itself is not a draft");
  // It removes what it reads, so a file of the project must not be taken for a draft.
  put(dir, { "docs/state.md": good });
  commit(dir);
  assert.equal(run(dir, script("handoff.mjs"), ["--from", "docs/state.md"]).code, 1);
  assert.ok(fs.existsSync(path.join(dir, "docs/state.md")));
});

test("every skill that writes the handoff may run handoff.mjs", () => {
  for (const name of ["design", "handoff", "release"]) {
    const text = fs.readFileSync(path.join(ROOT, "skills", name, "SKILL.md"), "utf8");
    assert.match(text.match(/^allowed-tools:.*$/m)?.[0] ?? "", /Bash\(node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/handoff\.mjs" \*\)/, name);
    assert.match(text.split("---").slice(2).join("---"), /scripts\/handoff\.mjs" --from/, name);
  }
});

// Found when the same project was built a second time.

test("an account that reached its usage limit ends the run at once and asks the owner nothing", async () => {
  const LIMIT = "You've hit your monthly spend limit · your 5-hour limit resets 3pm";
  for (const mode of [{}, { parallel: 2 }]) {
    let calls = 0;
    const dir = app(roadmap([row("S1.1")]));
    const res = await loop(dir, () => { calls++; return { ...done(0), error: LIMIT }; }, { ...mode, maxRetries: 2 });
    assert.equal(calls, 1, "another try cannot work");
    assert.equal(res.outcome, "usage_limit", JSON.stringify(res));
    assert.match(res.reason, /resets 3pm/);
    assert.match(handoff(dir), /^State: active$/m);
    assert.match(handoff(dir), /resets 3pm/);
    assert.match(handoff(dir), /S1\.1/);
  }
  let reviews = 0;
  const res = await loop(app(roadmap([row("S1.1", { risk: "large" })])), ({ dir, slice }) => { build(dir, slice); return done(); }, { parallel: 2, runReviewer: () => { reviews++; return { ready: false, usd: 0, seconds: 1, error: LIMIT }; } });
  assert.equal(res.outcome, "usage_limit");
  assert.equal(reviews, 1);
  assert.match(res.reason, /forge-worker\//, "the finished work is kept and named");
});

test("a short rate limit is still tried again", async () => {
  let calls = 0;
  const res = await loop(app(roadmap([row("S1.1")])), ({ dir, slice }) => { if (++calls === 1) return { ...done(0), error: "429 too many requests" }; build(dir, slice); return done(); }, { parallel: 2, maxRetries: 1 });
  assert.equal(res.outcome, "milestone_demo", JSON.stringify(res));
});

test("a long summary of the reviewer is kept, and a cut is marked", async () => {
  const review = async (summary) => {
    const res = await loop(app(roadmap([row("S1.1", { risk: "large" })])), ({ dir, slice }) => { build(dir, slice); return done(); }, { parallel: 2, runReviewer: () => ({ ready: true, findings: "", summary, usd: 0.1, seconds: 1, error: null }) });
    return fs.readFileSync(res.demoBundle, "utf8");
  };
  assert.match(await review(`${"a ".repeat(900)}LAST POINT`), /LAST POINT/);
  const cut = await review(`${"a ".repeat(5000)}LAST POINT`);
  assert.doesNotMatch(cut, /LAST POINT/);
  assert.match(cut, /\(cut here/);
});

test("the demo bundle shows the first points and folds the rest, and says that a point can be out of date", async () => {
  const prompts = [];
  const many = Array.from({ length: 9 }, (_, i) => `FORGE-NOTE: point ${i + 1}.`).join("\n");
  const work = ({ dir, slice, prompt }) => { prompts.push(prompt); build(dir, slice); return done(0.1, many); };
  const plain = await loop(app(roadmap([row("S1.1")])), work, { parallel: 2 });
  assert.doesNotMatch(fs.readFileSync(plain.demoBundle, "utf8"), /browser/, "a project without an interface has no pages");
  const ui = app(roadmap([row("S1.1")]));
  put(ui, { "docs/design-system.md": "# Design\n" });
  commit(ui);
  const res = await loop(ui, work, { parallel: 2 });
  assert.match(prompts[0], /most important first/);
  assert.match(prompts[0], /another slice/);
  const bundle = fs.readFileSync(res.demoBundle, "utf8");
  const fold = bundle.indexOf("<details><summary>S1.1: 4 more");
  assert.ok(fold > bundle.indexOf("point 5.") && fold < bundle.indexOf("point 6.") && bundle.indexOf("point 9.") < bundle.indexOf("</details>"), bundle);
  assert.match(bundle, /later slice may have settled/);
  assert.match(bundle, /No gate opened a page in a browser/);
});

const WRITE = "node .claude/hooks/forge-handoff.mjs --from HANDOFF.draft.md";

test("a session with an active handoff is told the command that can write it", () => {
  const dir = app(roadmap([row("S1.1")]));
  const digest = () => {
    put(dir, { ".claude/HANDOFF.md": `# Handoff\n\nState: active\nMilestone: M1\nSlice: S1.1\n\n## Exact Next Step\n\n- ${"đ".repeat(400)}\n\n## Open PO Questions / Blockers\n\n- LAST QUESTION\n` });
    return JSON.parse(run(dir, path.join(ROOT, "hooks/start.mjs"), [], { input: JSON.stringify({ cwd: dir, source: "startup" }) }).out).hookSpecificOutput.additionalContext;
  };
  assert.ok(digest().includes(WRITE));
  assert.match(digest(), /LAST QUESTION/, "the command does not push the questions out");
  assert.ok(fs.readFileSync(path.join(ROOT, "skills/work/references/contract.md"), "utf8").includes(WRITE));
  put(dir, { ".claude/hooks/forge-handoff.mjs": "// an older copy, which cannot write\n" });
  assert.ok(!digest().includes("--from"), "a project with older hooks is not told a command that does nothing");
});

test("a project allows that one command, and it works from the installed hook", () => {
  const dir = app(roadmap([row("S1.1")]));
  const { allow } = JSON.parse(fs.readFileSync(path.join(dir, ".claude/settings.json"), "utf8")).permissions;
  assert.deepEqual(allow, [`Bash(${WRITE})`, `PowerShell(${WRITE})`]);
  put(dir, { "HANDOFF.draft.md": "# Handoff\n\nState: active\nSlice: S1.2\n" });
  const r = run(dir, path.join(dir, ".claude/hooks/forge-handoff.mjs"), ["--from", "HANDOFF.draft.md"]);
  assert.equal(r.code, 0, r.err);
  assert.match(handoff(dir), /S1\.2/);
  assert.ok(!fs.existsSync(path.join(dir, "HANDOFF.draft.md")));
  put(dir, { "HANDOFF.draft.md": "no state\n" });
  const bad = run(dir, path.join(dir, ".claude/hooks/forge-handoff.mjs"), ["--from", "HANDOFF.draft.md"]);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /needs a line State/);
  const off = project({});
  apply(off, "--mode", "shared", "--check", "node -e 0", "--handoff", "off");
  assert.equal(JSON.parse(fs.readFileSync(path.join(off, ".claude/settings.json"), "utf8")).permissions.allow, undefined);
});

// A loop worker was refused the skill `work` as soon as the skill had allowed-tools. A chat session would be asked each time.
test("a skill that may start by itself asks for no tools", () => {
  for (const name of fs.readdirSync(path.join(ROOT, "skills"))) {
    const head = fs.readFileSync(path.join(ROOT, "skills", name, "SKILL.md"), "utf8").split(/^---\r?$/m)[1];
    if (!/^disable-model-invocation: true/m.test(head)) assert.doesNotMatch(head, /^allowed-tools:/m, name);
  }
});
