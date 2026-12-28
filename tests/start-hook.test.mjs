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
