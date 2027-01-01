// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REVIEW_SCHEMA,
  buildCmdShellLine,
  createClaudeAdapter,
  createFailoverAdapter,
  escapeCmdArg,
  isQuotaError,
  parseClaudeResult,
  parseCodexJsonl,
  parseReviewVerdict,
  pickWindowsBin,
  unwrapNpmCmdShim,
} from "../scripts/runner-adapters.mjs";

test("parseReviewVerdict handles strict JSON schema output and fails closed on ambiguous text", () => {
  assert.equal(REVIEW_SCHEMA.type, "object");
  assert.deepEqual(REVIEW_SCHEMA.required, ["verdict", "summary", "blockingFindings"]);

  const ok = parseReviewVerdict({ verdict: "ready", summary: "Clean slice", blockingFindings: [] }, "");
  assert.equal(ok.ready, true);
  assert.equal(ok.findings, "");

  const bad = parseReviewVerdict({
    verdict: "not_ready",
    summary: "Auth gap",
    blockingFindings: [{ dimension: "safety", file: "src/auth.js", message: "Missing CSRF check" }],
  }, "");
  assert.equal(bad.ready, false);
  assert.match(bad.findings, /\[safety\].*src\/auth\.js.*Missing CSRF check/);

  // Fallback text parsing when structured_output is absent:
  assert.equal(parseReviewVerdict(null, "All good.\n**ready**").ready, true);
  assert.equal(parseReviewVerdict(null, "ready to reject due to SQLi").ready, false);
  assert.equal(parseReviewVerdict({ verdict: "maybe" }, "ready").ready, false, "invalid schema verdict must fail closed");
});

test("parseCodexJsonl extracts token usage, final message, and errors", () => {
  const jsonl = [
    JSON.stringify({ type: "thread.started", thread_id: "t1" }),
    JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Slice completed" } }),
    JSON.stringify({ type: "turn.completed", usage: { input_tokens: 1200, cached_input_tokens: 900, output_tokens: 300 } }),
  ].join("\n");

  const ok = parseCodexJsonl(jsonl, "", { status: 0, stderr: "", error: null }, 12);
  assert.equal(ok.error, null);
  assert.equal(ok.text, "Slice completed");
  assert.equal(ok.tokens.input, 1200);
  assert.equal(ok.tokens.cachedInput, 900);
  assert.equal(ok.tokens.output, 300);

  const errJsonl = JSON.stringify({ type: "error", message: "Rate limit exceeded (429)" });
  const failed = parseCodexJsonl(errJsonl, "", { status: 1, stderr: "", error: null }, 2);
  assert.match(failed.error, /Rate limit exceeded/);
  assert.equal(isQuotaError(failed.error), true);
});

test("pickWindowsBin prefers .exe over .cmd over extensionless POSIX shims", () => {
  assert.deepEqual(
    pickWindowsBin(["C:\\npm\\codex", "C:\\npm\\codex.cmd", "C:\\npm\\codex.ps1"], "codex"),
    { bin: "C:\\npm\\codex.cmd", useShell: true },
  );
  assert.deepEqual(
    pickWindowsBin(["C:\\bin\\codex.exe", "C:\\npm\\codex.cmd"], "codex"),
    { bin: "C:\\bin\\codex.exe", useShell: false },
  );
});

test("isQuotaError distinguishes quota/rate-limit errors from ordinary errors", () => {
  assert.equal(isQuotaError("Error 429: rate_limit_exceeded"), true);
  assert.equal(isQuotaError("You have hit your usage limit for Claude"), true);
  assert.equal(isQuotaError("API overloaded_error"), true);
  assert.equal(isQuotaError("SyntaxError: unexpected token"), false);
  assert.equal(isQuotaError(""), false);
});

test("createFailoverAdapter switches primary -> fallback on quota error and supports cross-model reviewer", async () => {
  const log = [];
  const claudeStub = {
    name: "claude",
    runSlice: () => { log.push("claude:slice"); return { usd: 0.05, seconds: 1, text: "", error: "429 rate_limit_exceeded" }; },
    runReviewer: () => { log.push("claude:review"); return { ready: true, findings: "", usd: 0.1, seconds: 1, error: null }; },
  };
  const codexStub = {
    name: "codex",
    runSlice: () => { log.push("codex:slice"); return { usd: 0, seconds: 3, text: "done", error: null }; },
    runReviewer: () => { log.push("codex:review"); return { ready: true, findings: "", usd: 0, seconds: 2, error: null }; },
  };

  const adapter = createFailoverAdapter({ primary: claudeStub, fallback: codexStub, reviewerPrimary: codexStub, reviewerFallback: claudeStub });
  const s = await adapter.runSlice({ dir: ".", prompt: "hi", maxUsd: 2 });
  assert.equal(s.error, null);
  assert.equal(s.runtime, "codex");
  assert.equal(s.failoverFrom, "claude");
  assert.equal(s.failoverTo, "codex");
  assert.equal(s.usd, 0.05, "must preserve primary spend alongside fallback");

  const r = await adapter.runReviewer({ dir: ".", slice: { id: "S1.1", goal: "x" }, baseCommit: "HEAD", maxUsd: 2 });
  assert.equal(r.ready, true);
  assert.equal(r.runtime, "codex");
  assert.deepEqual(log, ["claude:slice", "codex:slice", "codex:review"]);

  // Non-quota error must NOT trigger failover.
  const noFail = createFailoverAdapter({
    primary: { name: "claude", runSlice: () => ({ usd: 0.1, seconds: 1, text: "", error: "invalid JSON" }) },
    fallback: { name: "codex", runSlice: () => { throw new Error("must not be called"); } },
  });
  const nf = await noFail.runSlice({ dir: ".", prompt: "hi", maxUsd: 1 });
  assert.equal(nf.error, "invalid JSON");
  assert.equal(nf.runtime, "claude");

  // parseClaudeResult sanity
  const parsed = parseClaudeResult({
    stdout: JSON.stringify({ is_error: false, result: "ok", total_cost_usd: 0.42, structured_output: { verdict: "ready", summary: "ok", blockingFindings: [] } }),
    stderr: "",
    status: 0,
    error: null,
  }, 5);
  assert.equal(parsed.usd, 0.42);
  assert.equal(parsed.structuredOutput.verdict, "ready");
});

test("runner-adapters review regressions: OpenAI strict schema, reviewer failover, last agent_message, object error, contradictory verdict (C1, C2, I3, I4, I7)", async () => {
  // C1: OpenAI Structured Outputs requires every key in properties to be listed in required when additionalProperties: false.
  const itemSchema = REVIEW_SCHEMA.properties.blockingFindings.items;
  assert.deepEqual([...itemSchema.required].sort(), Object.keys(itemSchema.properties).sort(), "every item property must be in required for OpenAI Structured Outputs");

  // I7: verdict "ready" with non-empty blockingFindings must fail closed.
  const contra = parseReviewVerdict({
    verdict: "ready",
    summary: "looks ok",
    blockingFindings: [{ dimension: "safety", file: "a.js", message: "SQL injection" }],
  }, "");
  assert.equal(contra.ready, false, "contradictory ready + blockingFindings must fail closed");

  // I4: multi-turn JSONL must keep LAST agent_message, and object error must preserve JSON for isQuotaError.
  const multiJsonl = [
    JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Checking diff..." } }),
    JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: '{"verdict":"ready","summary":"ok","blockingFindings":[]}' } }),
  ].join("\n");
  const lastRes = parseCodexJsonl(multiJsonl, "", { status: 0, stderr: "", error: null }, 3);
  assert.match(lastRes.text, /"verdict":"ready"/, "must capture LAST agent_message, not first");

  const objErr = parseCodexJsonl(JSON.stringify({ type: "error", error: { code: "rate_limit_exceeded" } }), "", { status: 1, stderr: "", error: null }, 1);
  assert.equal(isQuotaError(objErr.error), true, "object error without .message must still be detectable by isQuotaError");

  // C2 + I3: createFailoverAdapter({ primary, fallback, reviewerPrimary }) must fail over runReviewer on quota error AND keep primaryError.
  let revFallbackCalled = false;
  const p = {
    name: "claude",
    runSlice: () => ({ usd: 0, seconds: 1, text: "", error: null }),
    runReviewer: () => ({ ready: false, findings: "429 rate_limit_exceeded", usd: 0.05, seconds: 1, error: "429 rate_limit_exceeded" }),
  };
  const fb = {
    name: "codex",
    runSlice: () => ({ usd: 0, seconds: 1, text: "", error: null }),
    runReviewer: () => { revFallbackCalled = true; return { ready: true, findings: "", usd: 0, seconds: 2, error: null }; },
  };
  const ad = createFailoverAdapter({ primary: p, fallback: fb, reviewerPrimary: p });
  const rev = await ad.runReviewer({ dir: ".", slice: { id: "S1.1", goal: "x" }, baseCommit: "HEAD", maxUsd: 2 });
  assert.equal(revFallbackCalled, true, "reviewer MUST fail over to fallback when reviewerFallback is omitted");
  assert.equal(rev.ready, true);
  assert.equal(rev.failoverFrom, "claude");
  assert.equal(rev.failoverTo, "codex");
  assert.match(rev.primaryError, /429/);

  // Ensure --fallback none with cross-model reviewerPrimary does NOT fall back silently.
  let unexpectedFallback = false;
  const crossOnly = createFailoverAdapter({
    primary: { name: "claude", runSlice: () => ({}), runReviewer: () => { unexpectedFallback = true; return { ready: true }; } },
    fallback: null,
    reviewerPrimary: { name: "codex", runReviewer: () => ({ ready: false, error: "429 rate_limit", usd: 0, seconds: 1 }) },
  });
  await crossOnly.runReviewer({ dir: ".", slice: { id: "S1.1", goal: "x" }, baseCommit: "HEAD", maxUsd: 1 });
  assert.equal(unexpectedFallback, false, "fallback: null must NOT silently fall back to primary on reviewer");

  // C4: escapeCmdArg neutralizes cmd.exe metacharacters inside JSON payloads.
  const escaped = escapeCmdArg('{"type":"object","desc":"a & b | c"}');
  assert.doesNotMatch(escaped, /(^|[^^])[&|<>%]/, "cmd.exe metacharacters must be caret-escaped");
});

test("runner-adapters double-check regressions: cmd bin quoting with spaces, %~dp0/.exe shim unwrapping, same-name reviewer failover (C1, I1, I2)", async () => {
  // C1: Executable path with spaces must use real quotes `"..."`, NEVER `^"..."^`.
  const cmdLine = buildCmdShellLine("C:\\Program Files\\Claude Code\\claude.cmd", ["-p", "--model", "sonnet"]);
  assert.ok(cmdLine.startsWith('"C:\\Program Files\\Claude Code\\claude.cmd" '), `bin must use real double quotes, got: ${cmdLine}`);

  // I1: unwrapNpmCmdShim must support both %dp0% and %~dp0 for JS and EXE shims.
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forge-shim-"));
  try {
    fs.mkdirSync(path.join(tmp, "dist"), { recursive: true });
    const jsTarget = path.join(tmp, "dist", "cli.js");
    const exeTarget = path.join(tmp, "dist", "tool.exe");
    fs.writeFileSync(jsTarget, "");
    fs.writeFileSync(exeTarget, "");
    const tildeCmd = path.join(tmp, "tool-js.cmd");
    const exeCmd = path.join(tmp, "tool-exe.cmd");
    fs.writeFileSync(tildeCmd, '@node "%~dp0\\dist\\cli.js" %*\r\n');
    fs.writeFileSync(exeCmd, '@"%~dp0\\dist\\tool.exe" %*\r\n');

    assert.deepEqual(unwrapNpmCmdShim(tildeCmd), { bin: process.execPath, prefixArgs: [jsTarget] });
    assert.deepEqual(unwrapNpmCmdShim(exeCmd), { bin: exeTarget, prefixArgs: [] });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // I2: Distinct adapter instance with same name as primary (`--runner claude --fallback codex --reviewer-runner claude`) must still fail over to fallback (codex), NOT primary.
  let fbCalled = false;
  const p1 = { name: "claude", runSlice: () => ({}), runReviewer: () => ({ ready: false, error: "429 rate_limit", usd: 0, seconds: 1 }) };
  const p2 = { name: "claude", runSlice: () => ({}), runReviewer: () => ({ ready: false, error: "429 rate_limit", usd: 0, seconds: 1 }) };
  const fb = { name: "codex", runSlice: () => ({}), runReviewer: () => { fbCalled = true; return { ready: true, findings: "", usd: 0, seconds: 1, error: null }; } };
  const ad = createFailoverAdapter({ primary: p1, fallback: fb, reviewerPrimary: p2 });
  const r = await ad.runReviewer({ dir: ".", slice: { id: "S1.1", goal: "x" }, baseCommit: "HEAD", maxUsd: 1 });
  assert.equal(fbCalled, true, "same-name reviewerPrimary must fail over to fallback, not primary");
  assert.equal(r.failoverTo, "codex");

  // Malformed non-empty blockingFindings with empty message must still fail closed.
  const emptyMsg = parseReviewVerdict({ verdict: "ready", summary: "ok", blockingFindings: [{ dimension: "safety", file: null, message: "" }] }, "");
  assert.equal(emptyMsg.ready, false, "non-empty blockingFindings with empty message must fail closed");
});

test("createClaudeAdapter runs asynchronously (concurrent calls overlap) and aborts cleanly via AbortSignal", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forge-async-adapter-"));
  const oldBin = process.env.CLAUDE_BIN;
  try {
    const fakeJs = path.join(tmp, "fake-claude.mjs");
    fs.writeFileSync(
      fakeJs,
      `import fs from "node:fs";
const delay = Number(process.env.FAKE_DELAY_MS || 250);
const log = (what) => process.env.FAKE_LOG && fs.appendFileSync(process.env.FAKE_LOG, what + "\\n");
log("start");
setTimeout(() => {
  log("end");
  process.stdout.write(JSON.stringify({ total_cost_usd: 0.01, result: "ok", is_error: false }));
}, delay);\n`,
    );
    let binPath;
    if (process.platform === "win32") {
      binPath = path.join(tmp, "fake-claude.cmd");
      fs.writeFileSync(binPath, '@node "%~dp0\\fake-claude.mjs" %*\r\n');
    } else {
      binPath = path.join(tmp, "fake-claude.sh");
      fs.writeFileSync(binPath, `#!/bin/sh\nexec "${process.execPath}" "${fakeJs}" "$@"\n`, { mode: 0o755 });
    }
    process.env.CLAUDE_BIN = binPath;
    // Long enough that the second one starts before the first ends, also on a busy machine.
    process.env.FAKE_DELAY_MS = "1500";
    process.env.FAKE_LOG = path.join(tmp, "order.txt");

    const adapter = createClaudeAdapter();
    const [a, b] = await Promise.all([
      adapter.runSlice({ dir: tmp, prompt: "one", maxUsd: 1 }),
      adapter.runSlice({ dir: tmp, prompt: "two", maxUsd: 1 }),
    ]);
    assert.equal(a.error, null, a.error);
    assert.equal(b.error, null, b.error);
    // One after the other would be start, end, start, end. The order does not depend on the speed of the machine.
    assert.deepEqual(fs.readFileSync(process.env.FAKE_LOG, "utf8").trim().split("\n"), ["start", "start", "end", "end"]);
    delete process.env.FAKE_LOG;

    // AbortSignal must cancel a slow child immediately and return aborted: true.
    process.env.FAKE_DELAY_MS = "10000";
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 80);
    const tAbort = Date.now();
    const aborted = await adapter.runSlice({ dir: tmp, prompt: "cancel me", maxUsd: 1, signal: ac.signal });
    const abortMs = Date.now() - tAbort;
    assert.equal(aborted.aborted, true, JSON.stringify(aborted));
    assert.ok(abortMs < 3000, `expected fast abort, took ${abortMs}ms`);
  } finally {
    if (oldBin === undefined) delete process.env.CLAUDE_BIN;
    else process.env.CLAUDE_BIN = oldBin;
    delete process.env.FAKE_DELAY_MS;
    delete process.env.FAKE_LOG;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
