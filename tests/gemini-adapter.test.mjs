// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  createFailoverAdapter,
  createGeminiAdapter,
  isQuotaError,
  parseGeminiJson,
  truncateUtf8Bytes,
} from "../scripts/runner-adapters.mjs";
import { git, project, put } from "./helpers.mjs";

test("parseGeminiJson handles flat stats, nested stats.models, leading log lines, and structured errors", () => {
  const flat = parseGeminiJson(
    JSON.stringify({ response: "Done.", stats: { promptTokens: 120, responseTokens: 45, cachedTokens: 30 } }),
    { status: 0, stderr: "", error: null },
    2.5,
  );
  assert.equal(flat.error, null);
  assert.equal(flat.text, "Done.");
  assert.deepEqual(flat.tokens, { input: 120, cachedInput: 30, output: 45 });
  assert.equal(flat.usd, 0);

  const nested = parseGeminiJson(
    'Loaded workspace config.\n{"response":"ok","stats":{"models":{"gemini-2.5-pro":{"tokens":{"prompt":300,"candidates":80,"cached":100}}}}}',
    { status: 0, stderr: "", error: null },
    1.2,
  );
  assert.equal(nested.error, null);
  assert.deepEqual(nested.tokens, { input: 300, cachedInput: 100, output: 80 });

  const errObj = parseGeminiJson(
    JSON.stringify({ response: "", error: { message: "RESOURCE_EXHAUSTED: quota exceeded" } }),
    { status: 1, stderr: "", error: null },
    0.5,
  );
  assert.match(errObj.error, /RESOURCE_EXHAUSTED/);
  assert.equal(isQuotaError(errObj.error), true, "RESOURCE_EXHAUSTED must trigger quota failover");
});

test("createGeminiAdapter executes via fake CLI shim, passes yolo/plan flags, embeds bounded git diff + contextMap in review, parses fenced JSON, and aborts via AbortSignal", async () => {
  const dir = project({ "src/a.js": "export const x = 1;\n" });
  const baseCommit = git(dir, "rev-parse", "HEAD").trim();
  put(dir, {
    "src/a.js": "export const x = 42;\n",
    "src/new-feature.js": "export const freshFile = 'UNTRACKED_DIFF_MARKER';\n",
  });

  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-fake-gemini-"));
  const oldBin = process.env.GEMINI_BIN;
  try {
    const fakeJs = path.join(binDir, "fake-gemini.mjs");
    fs.writeFileSync(
      fakeJs,
      `import fs from "node:fs";
const stdin = fs.readFileSync(0, "utf8");
const args = process.argv.slice(2);
const delay = Number(process.env.FAKE_GEMINI_DELAY || 0);
setTimeout(() => {
  if (args.includes("plan")) {
    const hasDiff = stdin.includes("export const x = 42;") && stdin.includes("UNTRACKED_DIFF_MARKER") && stdin.includes("BLAST_MAP_MARKER");
    const verdict = { verdict: hasDiff ? "ready" : "not_ready", summary: hasDiff ? "looks good" : "missing diff/map", blockingFindings: hasDiff ? [] : [{ dimension: "proof", file: null, message: "missing context" }] };
    process.stdout.write(JSON.stringify({ response: "Here is my review verdict:\\n\`\`\`json\\n" + JSON.stringify(verdict) + "\\n\`\`\`\\nEnd of review.", stats: { promptTokens: 50, responseTokens: 20 } }));
  } else {
    process.stdout.write(JSON.stringify({ response: JSON.stringify({ args, stdin }), stats: { promptTokens: 10, responseTokens: 5 } }));
  }
}, delay);
`,
    );
    let binPath;
    if (process.platform === "win32") {
      binPath = path.join(binDir, "fake-gemini.cmd");
      fs.writeFileSync(binPath, '@node "%~dp0\\fake-gemini.mjs" %*\r\n');
    } else {
      binPath = path.join(binDir, "fake-gemini.sh");
      fs.writeFileSync(binPath, `#!/bin/sh\nexec "${process.execPath}" "${fakeJs}" "$@"\n`, { mode: 0o755 });
    }
    process.env.GEMINI_BIN = binPath;

    const adapter = createGeminiAdapter({ model: "pro", reviewerModel: "pro" });
    const sliceRes = await adapter.runSlice({ dir, prompt: "implement S1.1", model: "flash" });
    assert.equal(sliceRes.error, null, sliceRes.error);
    assert.equal(sliceRes.runtime, "gemini");
    assert.equal(sliceRes.model, "flash");
    const echo = JSON.parse(sliceRes.text);
    assert.ok(echo.args.includes("--approval-mode") && echo.args.includes("yolo"));
    assert.ok(echo.args.includes("-m") && echo.args.includes("flash"));
    assert.equal(echo.stdin, "implement S1.1");

    // Review runs in plan mode with embedded git diff + contextMap and parses fenced JSON.
    const revRes = await adapter.runReviewer({
      dir,
      slice: { id: "S1.1", goal: "Update x" },
      baseCommit,
      contextMap: "BLAST_MAP_MARKER: src/a.js",
    });
    assert.equal(revRes.error, null, revRes.error);
    assert.equal(revRes.ready, true, revRes.findings);

    // AbortSignal cancels slow run cleanly.
    process.env.FAKE_GEMINI_DELAY = "8000";
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 80);
    const ab = await adapter.runSlice({ dir, prompt: "slow", signal: ac.signal });
    assert.equal(ab.aborted, true);
  } finally {
    if (oldBin === undefined) delete process.env.GEMINI_BIN;
    else process.env.GEMINI_BIN = oldBin;
    delete process.env.FAKE_GEMINI_DELAY;
    fs.rmSync(binDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test("parseGeminiJson review regressions: preserves error.status/code, plain-text stdout quota error, and rejects JSON primitives/arrays (I7)", () => {
  const statusErr = parseGeminiJson(
    JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED", code: 429, message: "Request failed" } }),
    { status: 1, stderr: "", error: null },
    0.4,
  );
  assert.match(statusErr.error, /RESOURCE_EXHAUSTED/);
  assert.equal(isQuotaError(statusErr.error), true);

  const plainOut = parseGeminiJson("Error: 429 RESOURCE_EXHAUSTED on stdout", { status: 1, stderr: "", error: null }, 0.3);
  assert.match(plainOut.error, /RESOURCE_EXHAUSTED/);
  assert.equal(isQuotaError(plainOut.error), true);

  const primitive = parseGeminiJson("123", { status: 0, stderr: "", error: null }, 0.1);
  assert.ok(primitive.error, "JSON primitive must be rejected as invalid Gemini output");
  const arr = parseGeminiJson("[]", { status: 0, stderr: "", error: null }, 0.1);
  assert.ok(arr.error, "JSON array must be rejected as invalid Gemini output");
});

test("double-check regressions: boundedGitDiff blocks secrets & holdouts, truncateUtf8Bytes never corrupts multi-byte chars, parseGeminiJson preserves stderr+stdout tail quota errors, and unfenced/multi-fence verdicts parse cleanly (C1, I1, I2, I3)", async () => {
  // I1: multi-byte UTF-8 boundary must never produce U+FFFD replacement char
  for (const [input, maxBytes] of [["aéb", 3], ["a€b", 4], ["a😀b", 5], ["M1 — Core", 6], ["xé", 2]]) {
    const out = truncateUtf8Bytes(input, maxBytes);
    assert.ok(!out.includes("\uFFFD"), `UTF-8 corruption on ${JSON.stringify(input)} @ ${maxBytes}: ${JSON.stringify(out)}`);
  }

  // I2: benign stderr startup noise must not hide stdout quota error; verbose stderr must preserve tail quota error
  const stderrNoise = parseGeminiJson("Error: 429 RESOURCE_EXHAUSTED", { status: 1, stderr: "Loaded cached credentials.\n", error: null }, 0.2);
  assert.equal(isQuotaError(stderrNoise.error), true, `stderr noise hid stdout quota error: ${stderrNoise.error}`);
  const longStderr = parseGeminiJson("", { status: 1, stderr: `${"init log line ".repeat(45)}\n429 RESOURCE_EXHAUSTED: quota limit`, error: null }, 0.2);
  assert.equal(isQuotaError(longStderr.error), true, `head-only slice clipped tail quota error: ${longStderr.error}`);

  // C1 + I3: secrets & repo holdouts (tracked & untracked) never enter Gemini reviewer stdin; unfenced & multi-fence JSON verdicts parse as ready
  const dir = project({
    "src/a.js": "export const a = 1;\n",
    ".env.production": "DB_PASS=initial\n",
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", holdout: { mode: "repo", dir: "qa/holdouts" } }),
  });
  const baseCommit = git(dir, "rev-parse", "HEAD").trim();
  put(dir, {
    "src/a.js": "export const a = 2;\n",
    ".env": "API_KEY=SECRET_UNTRACKED_ENV_999\n",
    ".env.production": "DB_PASS=SECRET_TRACKED_ENV_888\n",
    ".env.example": "API_KEY=example_safe_111\n",
    "id_rsa": "PRIVATE_KEY_SECRET_666\n",
    ".forge-holdouts/manifest.json": '{"oracle":"HIDDEN_HOLDOUT_DEFAULT_777"}\n',
    "qa/holdouts/manifest.json": '{"oracle":"HIDDEN_HOLDOUT_CUSTOM_555"}\n',
    "packages/web/node_modules/pkg/index.js": "export const dep = 'NESTED_NODE_MODULES_444';\n",
  });

  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-fake-gemini-dc-"));
  const oldBin = process.env.GEMINI_BIN;
  const capturedPath = path.join(binDir, "captured-stdin.txt");
  try {
    const fakeJs = path.join(binDir, "fake-gemini.mjs");
    fs.writeFileSync(
      fakeJs,
      `import fs from "node:fs";
const stdin = fs.readFileSync(0, "utf8");
fs.writeFileSync(${JSON.stringify(capturedPath)}, stdin);
const mode = process.env.FAKE_VERDICT_MODE || "unfenced";
const verdict = JSON.stringify({ verdict: "ready", summary: "ok", blockingFindings: [] });
const response = mode === "multi"
  ? "\`\`\`json\\n" + verdict + "\\n\`\`\`\\nRun:\\n\`\`\`sh\\nnpm test\\n\`\`\`"
  : "Review complete:\\n" + verdict;
process.stdout.write(JSON.stringify({ response, stats: { promptTokens: 20, responseTokens: 10 } }));
`,
    );
    let binPath;
    if (process.platform === "win32") {
      binPath = path.join(binDir, "fake-gemini.cmd");
      fs.writeFileSync(binPath, '@node "%~dp0\\fake-gemini.mjs" %*\r\n');
    } else {
      binPath = path.join(binDir, "fake-gemini.sh");
      fs.writeFileSync(binPath, `#!/bin/sh\nexec "${process.execPath}" "${fakeJs}" "$@"\n`, { mode: 0o755 });
    }
    process.env.GEMINI_BIN = binPath;

    const adapter = createGeminiAdapter({ model: "pro" });
    process.env.FAKE_VERDICT_MODE = "unfenced";
    const r1 = await adapter.runReviewer({ dir, slice: { id: "S1.1", goal: "Update a" }, baseCommit });
    assert.equal(r1.ready, true, `unfenced JSON verdict must parse as ready: ${r1.findings}`);

    const stdin = fs.readFileSync(capturedPath, "utf8");
    assert.ok(stdin.includes("export const a = 2;"), "normal source diff must be included");
    assert.ok(stdin.includes("example_safe_111"), ".env.example should stay allowed");
    for (const secret of [
      "SECRET_UNTRACKED_ENV_999",
      "SECRET_TRACKED_ENV_888",
      "PRIVATE_KEY_SECRET_666",
      "HIDDEN_HOLDOUT_DEFAULT_777",
      "HIDDEN_HOLDOUT_CUSTOM_555",
      "NESTED_NODE_MODULES_444",
    ]) {
      assert.ok(!stdin.includes(secret), `boundedGitDiff leaked forbidden content: ${secret}`);
    }

    process.env.FAKE_VERDICT_MODE = "multi";
    const r2 = await adapter.runReviewer({ dir, slice: { id: "S1.1", goal: "Update a" }, baseCommit });
    assert.equal(r2.ready, true, `multi-fence response with trailing shell block must still extract json verdict: ${r2.findings}`);
  } finally {
    if (oldBin === undefined) delete process.env.GEMINI_BIN;
    else process.env.GEMINI_BIN = oldBin;
    delete process.env.FAKE_VERDICT_MODE;
    fs.rmSync(binDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test("createFailoverAdapter executes 3-hop claude -> codex -> gemini failover and strips Claude model override on cross-runtime hops", async () => {
  const seenModels = {};
  const claude = {
    name: "claude",
    runSlice: ({ model }) => {
      seenModels.claude = model;
      return { runtime: "claude", model, usd: 0.02, seconds: 1, error: "429 rate_limit_exceeded" };
    },
    runReviewer: () => ({ runtime: "claude", ready: false, error: "429 rate_limit", usd: 0.01, seconds: 1 }),
  };
  const codex = {
    name: "codex",
    runSlice: ({ model }) => {
      seenModels.codex = model;
      return { runtime: "codex", model: model ?? "codex-default", usd: 0, seconds: 1, error: "insufficient_quota" };
    },
    runReviewer: () => ({ runtime: "codex", ready: false, error: "quota_exceeded", usd: 0, seconds: 1 }),
  };
  const gemini = {
    name: "gemini",
    runSlice: ({ model }) => {
      seenModels.gemini = model;
      return { runtime: "gemini", model: model ?? "pro", usd: 0, seconds: 2, text: "ok", error: null };
    },
    runReviewer: ({ model }) => {
      seenModels.geminiRev = model;
      return { runtime: "gemini", model: model ?? "pro", ready: true, findings: "", usd: 0, seconds: 1, error: null };
    },
  };

  const failover = createFailoverAdapter({ primary: claude, fallbacks: [codex, gemini] });
  const r = await failover.runSlice({ dir: ".", prompt: "go", maxUsd: 2, model: "opus" });
  assert.equal(r.error, null);
  assert.equal(r.runtime, "gemini");
  assert.equal(r.failoverFrom, "claude");
  assert.equal(r.failoverTo, "gemini");
  assert.deepEqual(r.failoverChain, ["claude", "codex", "gemini"]);
  assert.equal(seenModels.claude, "opus");
  assert.equal(seenModels.codex, undefined, "Claude model 'opus' must be stripped before failing over to codex");
  assert.equal(seenModels.gemini, undefined, "Claude model 'opus' must be stripped before failing over to gemini");

  const rev = await failover.runReviewer({ dir: ".", slice: { id: "S1.1", goal: "x" }, baseCommit: "HEAD", maxUsd: 1, model: "opus" });
  assert.equal(rev.ready, true);
  assert.equal(rev.runtime, "gemini");
  assert.equal(seenModels.geminiRev, undefined);
});
