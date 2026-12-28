// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Layer 2 live two-session continuity runner for evals-factory/.
// Orchestrates Session 1 (builds part 1 + hands off) and Session 2 (fresh session resuming in the
// same workspace), aggregating cost, duration, and verification checks into a compare.mjs-compatible record.
//
//   node evals/session-chain.mjs --case handoff-resume-slice --plugin forge=. --model claude-sonnet-4-6 [--max-usd 10] [--out file.json]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { casesOf, discard, overlayPlugin } from "./compare.mjs";

const readIf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : null);

/** Resolves a POSIX shell executable, falling back to Git's bundled sh.exe on Windows. */
export function findShell() {
  if (process.platform !== "win32") return "sh";
  const direct = spawnSync("sh", ["--version"], { encoding: "utf8" });
  if (!direct.error && direct.status === 0) return "sh";
  const gitExec = spawnSync("git", ["--exec-path"], { encoding: "utf8" });
  if (gitExec.status === 0) {
    const execPath = gitExec.stdout.trim();
    for (const rel of [["..", "..", "..", "bin", "sh.exe"], ["..", "..", "..", "usr", "bin", "sh.exe"], ["..", "..", "bin", "sh.exe"]]) {
      const candidate = path.resolve(execPath, ...rel);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return "sh";
}

/** Loads the two sequential session prompts for a factory continuity case. */
export function chainSpec(caseDir) {
  const session1 = readIf(path.join(caseDir, "session1.md")) ?? readIf(path.join(caseDir, "prompt.md"));
  const session2 = readIf(path.join(caseDir, "session2.md")) ?? readIf(path.join(caseDir, "handoff-prompt.md"));
  if (!session1 || !session2) throw new Error(`${caseDir} needs session1.md and session2.md`);
  return { session1, session2 };
}

/** Runs Session 1 then Session 2 in one isolated temporary workspace and cleans up afterwards. */
export function runChain({ caseDir, setup, runner, verify }) {
  const spec = chainSpec(caseDir);
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "forge-chain-"));
  try {
    if (setup) setup(workspace);
    const r1 = runner({ session: 1, workspace, prompt: spec.session1 });
    if (r1?.error) return { case: path.basename(caseDir), score: 0, usd: r1.usd ?? 0, seconds: r1.seconds ?? 0, turns: r1.turns ?? 0, error: r1.error, handoffWritten: false, checks: {} };
    const handoffWritten = fs.existsSync(path.join(workspace, ".claude", "HANDOFF.md"));
    const r2 = runner({ session: 2, workspace, prompt: spec.session2 });
    const usd = (r1?.usd ?? 0) + (r2?.usd ?? 0);
    const seconds = (r1?.seconds ?? 0) + (r2?.seconds ?? 0);
    const turns = (r1?.turns ?? 0) + (r2?.turns ?? 0);
    if (r2?.error) return { case: path.basename(caseDir), score: 0, usd, seconds, turns, error: r2.error, handoffWritten, checks: {} };
    const checks = verify ? verify(workspace) : {};
    const values = Object.values(checks);
    const score = values.length ? values.filter(Boolean).length / values.length : 1;
    return { case: path.basename(caseDir), score, usd, seconds, turns, error: null, handoffWritten, checks };
  } finally {
    discard(workspace);
  }
}

function runCli() {
  const text = { type: "string" };
  const { values: v } = parseArgs({ options: {
    case: text, plugin: { ...text, default: "forge=." }, model: { ...text, default: "sonnet" },
    "max-usd": { ...text, default: "10" }, out: text,
  } });
  const { dir, cases } = casesOf("factory");
  if (v.case && !cases.includes(v.case)) {
    process.stderr.write(`bieber-forge: no case ${v.case} in evals-factory (available: ${cases.join(", ")})\n`);
    process.exit(1);
  }
  const targetCases = v.case ? [v.case] : cases.filter((c) => fs.existsSync(path.join(dir, c, "session2.md")));
  const eq = v.plugin.indexOf("=");
  const name = eq === -1 ? v.plugin : v.plugin.slice(0, eq);
  const from = eq === -1 ? null : v.plugin.slice(eq + 1);
  if (eq !== -1 && !from) {
    process.stderr.write(`bieber-forge: --plugin "${v.plugin}" is missing a folder path after "="\n`);
    process.exit(1);
  }
  const pluginDir = from ? fs.mkdtempSync(path.join(os.tmpdir(), "forge-chain-plugin-")) : null;
  if (pluginDir) overlayPlugin(pluginDir, from);
  const sh = findShell();

  try {
    const runs = targetCases.map((c) => {
      const caseDir = path.join(dir, c);
      return runChain({
        caseDir,
        setup: (ws) => {
          const fixture = fs.existsSync(path.join(caseDir, "chain-fixture.sh")) ? "chain-fixture.sh" : "fixture.sh";
          const r = spawnSync(sh, [path.join(caseDir, fixture)], { cwd: ws, encoding: "utf8" });
          if (r.status !== 0) throw new Error(`fixture failed for ${c}: ${r.error?.message || r.stderr}`);
        },
        runner: ({ workspace, prompt }) => {
          const started = Date.now();
          const args = [
            "-p", prompt,
            "--output-format", "json",
            "--model", v.model,
            "--max-budget-usd", v["max-usd"],
            "--permission-mode", "bypassPermissions",
            "--allow-dangerously-skip-permissions",
            "--settings", '{"enabledPlugins":{}}',
            "--allowedTools", "Write", "Edit", "Bash", "Read", "Grep", "Glob",
          ];
          if (pluginDir) args.push("--plugin-dir", pluginDir);
          const bin = process.env.CLAUDE_BIN || "claude";
          const done = spawnSync(bin, args, { cwd: workspace, encoding: "utf8", maxBuffer: 1 << 27, shell: process.platform === "win32" && /\.cmd$/i.test(bin) });
          const seconds = (Date.now() - started) / 1000;
          if (done.error || done.status !== 0) {
            return { usd: 0, seconds, turns: 0, error: (done.error?.message || done.stderr || done.stdout || "claude failed").slice(0, 300) };
          }
          try {
            const parsed = JSON.parse(done.stdout);
            return { usd: parsed.total_cost_usd ?? 0, seconds, turns: parsed.num_turns ?? 0, error: parsed.is_error ? String(parsed.result) : null };
          } catch (e) {
            return { usd: 0, seconds, turns: 0, error: `invalid claude JSON output: ${e.message}` };
          }
        },
        verify: (ws) => {
          const t = spawnSync("npm test", { cwd: ws, encoding: "utf8", shell: true });
          const checks = { testsPass: t.status === 0 };
          const verifier = path.join(caseDir, "chain-verify.mjs");
          if (fs.existsSync(verifier)) {
            const vRun = spawnSync("node", [verifier, ws], { cwd: ws, encoding: "utf8" });
            checks.behaviorVerified = vRun.status === 0;
          }
          return checks;
        },
      });
    });
    const payload = [{ name, version: null, claude: null, model: v.model, partial: false, spent: runs.reduce((s, r) => s + r.usd, 0), runs }];
    if (v.out) fs.writeFileSync(v.out, `${JSON.stringify(payload, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } finally {
    if (pluginDir) discard(pluginDir);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runCli();
