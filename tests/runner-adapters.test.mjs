// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REVIEW_SCHEMA,
  createFailoverAdapter,
  isQuotaError,
  parseClaudeResult,
  parseCodexJsonl,
  parseReviewVerdict,
  pickWindowsBin,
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
