// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Runs the same cases against several plugins, each through `claude plugin eval`, and prints one table.
// Every contender gets the same prompts, graders, model and tools. Graders that ask if a plugin's own skill
// ran are left out. "none" is Claude Code without a plugin. The hooks of a contender run on your machine with
// a temporary home folder, so read them first. Every run is a real session on your account.
//
//   node evals/compare.mjs --plugin none --plugin forge=. --plugin superpowers=<folder> [--case <name>]...
//        [--runs 3] [--jobs 4] [--model <id>] [--judge <id>] [--max-usd 10 for each plugin] [--out <file.json>]
//   node evals/compare.mjs --show <file.json> [--show <file.json>]...      one table of several results
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SUITE = "forge-benchmark";
const text = { type: "string" };
const many = { type: "string", multiple: true, default: [] };
const { values: v } = parseArgs({ options: { plugin: many, case: many, runs: { ...text, default: "3" }, jobs: { ...text, default: "4" }, model: { ...text, default: "opus" },
  judge: { ...text, default: "sonnet" }, "max-usd": { ...text, default: "10" }, out: text, show: many } });

const mean = (list, f) => list.reduce((s, x) => s + f(x), 0) / (list.length || 1);
/** Tokens are not in the report of the command, so cost stands for them: the model is the same for all. */
function show(results) {
  const cases = [...new Set(results.flatMap((r) => r.runs.map((x) => x.case)))];
  const row = (label, runs) => [label.padEnd(24), ...results.map((r) => { const l = runs(r); return (l.length ? `${(100 * mean(l, (x) => x.score)).toFixed(0).padStart(4)}%  $${mean(l, (x) => x.usd).toFixed(2)}` : "-").padStart(16); })].join("");
  console.log(["mean score, mean cost".padEnd(24), ...results.map((r) => r.name.padStart(16))].join(""));
  for (const c of cases) console.log(row(c, (r) => r.runs.filter((x) => x.case === c)));
  console.log(row("ALL (each case the same)", (r) => cases.map((c) => r.runs.filter((x) => x.case === c)).filter((l) => l.length).map((l) => ({ score: mean(l, (x) => x.score), usd: mean(l, (x) => x.usd) }))));
  console.log(["perfect runs".padEnd(24), ...results.map((r) => `${r.runs.filter((x) => x.score === 1).length}/${r.runs.length}`.padStart(16))].join(""));
  console.log(["seconds".padEnd(24), ...results.map((r) => mean(r.runs, (x) => x.seconds).toFixed(0).padStart(16))].join(""));
  console.log("\nMissed, by grader");
  const graders = [...new Set(results.flatMap((r) => r.runs.flatMap((x) => Object.keys(x.checks).map((g) => `${x.case}/${g}`))))];
  for (const g of graders) {
    const cells = results.map((r) => { const l = r.runs.filter((x) => g.startsWith(`${x.case}/`)); return `${l.filter((x) => !x.checks[g.slice(x.case.length + 1)]).length}/${l.length}`; });
    if (cells.some((c) => !c.startsWith("0/"))) console.log([g.padEnd(56), ...cells.map((c) => c.padStart(7))].join(""));
  }
}

if (v.show.length) { show(v.show.flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8")))); process.exit(0); }

const base = fs.mkdtempSync(path.join(os.tmpdir(), "forge-compare-"));
const all = fs.readdirSync(HERE).filter((d) => fs.existsSync(path.join(HERE, d, "case.yaml")));
for (const c of v.case) if (!all.includes(c)) throw new Error(`no case ${c}`);
const results = [];
for (const spec of v.plugin) {
  const [name, from] = spec.split("=");
  const dir = path.join(base, name);
  if (from) fs.cpSync(path.resolve(from), dir, { recursive: true, filter: (f) => !/[\\/](\.git|node_modules|evals)$/.test(f) });
  else { fs.mkdirSync(path.join(dir, ".claude-plugin"), { recursive: true }); fs.writeFileSync(path.join(dir, ".claude-plugin/plugin.json"), JSON.stringify({ name, version: "0.0.0" })); }
  for (const c of v.case.length ? v.case : all) {
    fs.cpSync(path.join(HERE, c), path.join(dir, SUITE, c), { recursive: true });
    const graders = path.join(dir, SUITE, c, "graders");
    for (const g of fs.readdirSync(graders)) if (/^arm: with-only$/m.test(fs.readFileSync(path.join(graders, g), "utf8"))) fs.rmSync(path.join(graders, g));
  }
  const json = path.join(base, `${name}.json`);
  const run = spawnSync(process.env.CLAUDE_BIN || "claude", ["plugin", "eval", dir, "--eval-dir", SUITE, "--ablation", "none", "--runs", v.runs, "-j", v.jobs, "--scaffold", "--trust-plugin", "--no-publish",
    "--allow-tools", "Write", "Edit", "--model", v.model, "--judge-model", v.judge, "--max-cost-usd", v["max-usd"], "--json", json], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
  if (!fs.existsSync(json)) throw new Error(`${name}: ${run.stderr || run.stdout}`);
  const report = JSON.parse(fs.readFileSync(json, "utf8"));
  const runs = report.cases.flatMap((c) => Object.values(c.arms.with ?? Object.values(c.arms)[0]).map((r) => ({ case: c.name, score: r.score ?? 0, usd: r.costUsd ?? 0, seconds: r.durationSeconds ?? 0, turns: r.turns ?? 0, error: r.error ?? null,
    checks: Object.fromEntries((r.graders ?? []).map((g) => [g.name, g.passed])), notes: Object.fromEntries((r.graders ?? []).filter((g) => !g.passed).map((g) => [g.name, String(g.evidence ?? g.explanation).slice(0, 3000)])) })));
  results.push({ name, version: report.suite.plugins?.[0]?.version ?? null, claude: report.claudeVersion, model: v.model, partial: report.partial, spent: report.costUsd, runs });
  process.stderr.write(`${name}: ${runs.length} runs, $${report.costUsd.toFixed(2)}${report.partial ? ", stopped at the ceiling" : ""}\n`);
  if (v.out) fs.writeFileSync(v.out, `${JSON.stringify(results, null, 1)}\n`);
}
show(results);
fs.rmSync(base, { recursive: true, force: true });
