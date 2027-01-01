// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// The hook of the plugin itself. It runs in every session of every project.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { git, project, put, ROOT, run } from "./helpers.mjs";

const rules = fs.readFileSync(path.join(ROOT, "hooks/rules.md"), "utf8").trim();
const start = (dir, { env, input = JSON.stringify({ session_id: "s", cwd: dir, source: "startup" }) } = {}) => {
  const r = run(dir, path.join(ROOT, "hooks/start.mjs"), [], { env, input });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, "");
  return r.out ? r.json().hookSpecificOutput : null;
};

test("start hook: every session gets the rules, and nothing is written into the project", () => {
  const dir = project({ "a.js": "1\n" });
  assert.deepEqual(start(dir), { hookEventName: "SessionStart", additionalContext: rules });
  assert.equal(git(dir, "status", "--porcelain"), "");
});

test("start hook: one machine or one project can switch the rules off, and a personal file wins", () => {
  const dir = project();
  assert.equal(start(dir, { env: { BIEBER_FORGE: "off" } }), null);
  put(dir, { ".claude/forge.json": '{"rules": false}' });
  assert.equal(start(dir), null);
  put(dir, { ".claude/forge.local.json": '{"rules": true}' });
  assert.equal(start(dir).additionalContext, rules);
});

test("start hook: broken input, a broken configuration and a missing folder do not disturb the session", () => {
  const dir = project({ ".claude/forge.json": "{broken" }, { repo: false });
  assert.equal(start(dir).additionalContext, rules);
  assert.equal(start(dir, { input: "{not json" }).additionalContext, rules);
  assert.equal(start(dir, { input: '{"cwd": "/does/not/exist"}' }).additionalContext, rules);
});

test("start hook: the manifest runs a file that exists, also after the context was compacted", () => {
  const [entry, ...more] = JSON.parse(fs.readFileSync(path.join(ROOT, "hooks/hooks.json"), "utf8")).hooks.SessionStart;
  assert.equal(more.length, 0);
  assert.match(entry.matcher, /startup.*compact/);
  const file = entry.hooks[0].args[0].replace("${CLAUDE_PLUGIN_ROOT}", ROOT);
  assert.ok(fs.existsSync(file), file);
});

test("start hook: appends compact handoff digest only when .claude/HANDOFF.md is active, capped at 1,000 bytes", () => {
  const dir = project({ "a.js": "1\n" });
  const padding = "x".repeat(2500);
  put(dir, {
    "docs/roadmap.md": "| S1.2 | Payments | REQ-01 | medium | in_progress | demo |\n",
    ".claude/HANDOFF.md":
      `# Handoff\n\nState: active\nMilestone: M1 - Core\nSlice: S1.2 - Payments\nCheck Status: pass\n\n` +
      `## Exact Next Step\n\n- Implement payment adapter in src/pay.js\n\n## Dead Ends Tried\n\n- ${padding}\n`,
  });
  const ctx = start(dir).additionalContext;
  assert.ok(ctx.startsWith(rules));
  const extra = ctx.slice(rules.length);
  assert.ok(Buffer.byteLength(extra, "utf8") > 0);
  assert.ok(Buffer.byteLength(extra, "utf8") <= 1000, `extra was ${Buffer.byteLength(extra, "utf8")} bytes`);
  assert.match(extra, /S1\.2/);
  assert.match(extra, /Implement payment adapter/);
  assert.match(extra, /docs\/roadmap\.md/);
});

test("start hook: skips handoff injection when State is idle or handoff is disabled in forge.json", () => {
  const dir = project({ "a.js": "1\n" });
  put(dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: idle\nSlice: none\n" });
  assert.equal(start(dir).additionalContext, rules);

  put(dir, {
    ".claude/HANDOFF.md": "# Handoff\n\nState: active\nSlice: S1.1\n",
    ".claude/forge.json": '{"handoff": false}',
  });
  assert.equal(start(dir).additionalContext, rules);
});

test("start hook: includes [STALE HANDOFF] notice on compact when snapshot reports newer dirty files", () => {
  const dir = project({ "a.js": "1\n" });
  const handoff = path.join(dir, ".claude/HANDOFF.md");
  put(dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: active\nSlice: S1.2\n\n## Exact Next Step\n\n- Finish adapter\n" });
  const past = new Date(Date.now() - 20_000);
  fs.utimesSync(handoff, past, past);
  put(dir, { "a.js": "2\n" });
  run(dir, path.join(ROOT, "templates/hooks/forge-handoff.mjs"), ["--precompact"], {
    input: JSON.stringify({ session_id: "s", cwd: dir }),
  });

  const ctx = start(dir, { input: JSON.stringify({ session_id: "s", cwd: dir, source: "compact" }) }).additionalContext;
  const extra = ctx.slice(rules.length);
  assert.match(extra, /\[STALE HANDOFF\]/);
  assert.match(extra, /a\.js/);
  assert.ok(Buffer.byteLength(extra, "utf8") <= 1000);

  // Refreshing .claude/HANDOFF.md must immediately clear the stale banner on the next session.
  const future = new Date(Date.now() + 20_000);
  put(dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: active\nSlice: S1.2\n\n## Exact Next Step\n\n- Fresh step\n" });
  fs.utimesSync(handoff, future, future);
  const refreshed = start(dir, { input: JSON.stringify({ session_id: "s2", cwd: dir, source: "startup" }) }).additionalContext;
  assert.doesNotMatch(refreshed.slice(rules.length), /\[STALE HANDOFF\]/);
  assert.match(refreshed.slice(rules.length), /Fresh step/);
});

test("start hook: survives corrupted snapshot file without crashing", () => {
  const dir = project({ "a.js": "1\n" });
  put(dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: active\nSlice: S1.1\n\n## Exact Next Step\n\n- Continue\n" });
  const forgeDir = path.join(dir, ".git", "forge");
  fs.mkdirSync(forgeDir, { recursive: true });
  fs.writeFileSync(path.join(forgeDir, "bad.handoff.json"), "{corrupt");
  const ctx = start(dir).additionalContext;
  assert.ok(ctx.startsWith(rules));
  assert.match(ctx.slice(rules.length), /S1\.1/);
});

test("start hook: rules:false still injects active handoff digest independently, and skips [FILL:] or annotated idle", () => {
  const dir = project({ "a.js": "1\n" });
  put(dir, {
    ".claude/forge.json": '{"rules": false}',
    ".claude/HANDOFF.md": "# Handoff\n\nState: active\nSlice: S1.3\n\n## Exact Next Step\n\n- Ship API\n",
  });
  const out = start(dir);
  assert.ok(out, "handoff digest should emit even when rules: false");
  assert.ok(!out.additionalContext.includes("Bieber Forge. For every change to code:"));
  assert.match(out.additionalContext, /S1\.3/);
  assert.match(out.additionalContext, /Ship API/);

  // Unfilled template or annotated idle must NOT be injected.
  put(dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: [FILL: active | idle]\n" });
  assert.equal(start(dir), null);
  put(dir, { ".claude/HANDOFF.md": "# Handoff\n\nState: idle (v0.4 shipped)\n" });
  assert.equal(start(dir), null);
});

test("start hook: personal mode never tells agent to update docs/roadmap.md, and stale banner only fires on compact", () => {
  const dir = project({ "a.js": "1\n" });
  put(dir, {
    ".claude/forge.local.json": '{"mode": "personal"}',
    ".claude/roadmap.md": "| S1.1 | Core | REQ-01 | medium | in_progress | demo |\n",
    ".claude/HANDOFF.md": "# Handoff\n\nState: active\nSlice: S1.1\n\n## Exact Next Step\n\n- Build\n",
  });
  const past = new Date(Date.now() - 20_000);
  fs.utimesSync(path.join(dir, ".claude/HANDOFF.md"), past, past);
  put(dir, { "a.js": "2\n" });
  run(dir, path.join(ROOT, "templates/hooks/forge-handoff.mjs"), ["--precompact"], {
    input: JSON.stringify({ session_id: "s", cwd: dir }),
  });

  // On startup (not compact), stale PreCompact snapshot must NOT inject stale banner.
  const startupCtx = start(dir, { input: JSON.stringify({ session_id: "s2", cwd: dir, source: "startup" }) }).additionalContext;
  assert.doesNotMatch(startupCtx.slice(rules.length), /\[STALE HANDOFF\]/);
  assert.doesNotMatch(startupCtx.slice(rules.length), /docs\/roadmap\.md/);
  assert.match(startupCtx.slice(rules.length), /\.claude\/roadmap\.md/);

  // On compact, stale banner DOES appear.
  const compactCtx = start(dir, { input: JSON.stringify({ session_id: "s2", cwd: dir, source: "compact" }) }).additionalContext;
  assert.match(compactCtx.slice(rules.length), /\[STALE HANDOFF\]/);
});

test("start hook: caps verbose Exact Next Step so Dead Ends Tried survives 1,000-byte truncation", () => {
  const dir = project({ "a.js": "1\n" });
  put(dir, {
    ".claude/HANDOFF.md":
      `# Handoff\n\nState: active\nSlice: S1.1\n\n` +
      `## Exact Next Step\n\n- ${"long-step ".repeat(80)}\n\n` +
      `## Dead Ends Tried\n\n- NEVER_USE_GLOBAL_SET\n`,
  });
  const extra = start(dir).additionalContext.slice(rules.length);
  assert.ok(Buffer.byteLength(extra, "utf8") <= 1000);
  assert.match(extra, /NEVER_USE_GLOBAL_SET/);
});

test("start hook: output is byte-identical across repeated calls for prompt-cache stability", () => {
  const dir = project({ "a.js": "1\n" });
  put(dir, {
    "docs/roadmap.md": "| S1.1 | Core | REQ-01 | medium | in_progress | demo |\n",
    ".claude/HANDOFF.md": "# Handoff\n\nUpdated: 2026-12-28 15:00 UTC\nState: active\nMilestone: M1\nSlice: S1.1\n\n## Exact Next Step\n\n- Implement parser\n",
  });
  const r1 = start(dir).additionalContext;
  const r2 = start(dir).additionalContext;
  assert.equal(r1, r2);
  assert.doesNotMatch(r1, /2026-12-28 15:00/, "volatile Updated timestamp must never be injected into prefix");
});

test("start hook: open work files are named with their next step, within 1,000 bytes, and a quiet project costs nothing", () => {
  const work = (n, status = "approved") => `# Task ${n}\nStatus: ${status}\n\n## Now\n- Do ${n} ${"x".repeat(400)}\n`;
  const dir = project({ "a.js": "1\n", "docs/work/one.md": work(1) });
  const extra = start(dir).additionalContext.slice(rules.length);
  assert.match(extra, /^\n---\nOpen work in this project\.[^\n]*\n- docs\/work\/one\.md: Task 1 \(open\)\n {2}Next: Do 1 x/);
  put(dir, Object.fromEntries([2, 3, 4, 5].map((n) => [`docs/work/${n}.md`, work(n)])));
  put(dir, { ".claude/HANDOFF.md": `State: active\nSlice: S1\n\n## Exact Next Step\n\n- ${"y".repeat(300)}\n` });
  const both = start(dir).additionalContext.slice(rules.length);
  assert.match(both, /Active Bieber Forge handoff[\s\S]*Open work in this project/);
  assert.ok(Buffer.byteLength(both) <= 1000, `${Buffer.byteLength(both)}`);
  const quiet = project({ "docs/work/one.md": work(1, "done"), "docs/work/note.md": "# a note\n" });
  assert.equal(start(quiet).additionalContext, rules);
  put(dir, { ".claude/forge.json": '{"handoff": false}' });
  assert.equal(start(dir).additionalContext, rules);
});
