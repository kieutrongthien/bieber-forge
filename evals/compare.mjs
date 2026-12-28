// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Runs the same cases against several plugins, each through `claude plugin eval`, and prints one table.
// Every contender gets the same prompts, graders, model and tools. Graders that ask if a plugin's own skill
// ran are left out of the score. Instead the trace of each run says which of its own skills started and which
// of its files it read, for every contender alike. "none" is Claude Code without a plugin. Agents may write,
// edit and run shell commands in the scaffold, as the cases allow. The hooks of a contender run on your machine
// with a temporary home folder, so read them first. Every run is a real session on your account.
//
//   node evals/compare.mjs --plugin none --plugin forge=. --plugin superpowers=<folder> [--case <name>]...
//        [--set dev|holdout|factory] [--runs 3] [--jobs 4] [--model <id>] [--judge <id>] [--max-usd 10 for each call] [--out <file.json>]
//        [--fill] [--no-shell]
//   --plugin name=<folder>+<overlay> tries a variant: the folder, with the files of the overlay on top.
//   --set holdout runs the cases of evals-holdout/, which check a change on work it was not designed on.
//   --fill keeps what is in --out and runs only what is missing, for example after a usage limit.
//   --no-shell does not grant Bash, for a machine where the sandbox of the command cannot start.
//   node evals/compare.mjs --show <file.json> [--show <file.json>]...      one table of several results
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ownSkill, usageOf } from "./trace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SUITE = "forge-benchmark";
const text = { type: "string" };
const many = { type: "string", multiple: true, default: [] };
const SETS = { dev: HERE, holdout: path.join(HERE, "..", "evals-holdout"), factory: path.join(HERE, "..", "evals-factory"), "factory-hard": path.join(HERE, "..", "evals-factory-hard") };
const { values: v } = parseArgs({ options: { plugin: many, case: many, set: { ...text, default: "dev" }, runs: { ...text, default: "3" }, jobs: { ...text, default: "4" }, model: { ...text, default: "opus" },
  judge: { ...text, default: "sonnet" }, "max-usd": { ...text, default: "10" }, out: text, show: many, fill: { type: "boolean" }, "no-shell": { type: "boolean" } } });

const mean = (list, f) => list.reduce((s, x) => s + f(x), 0) / (list.length || 1);
/**
 * One column for each plugin and model. A run that ended in an error says nothing about the plugin, so it is
 * left out and counted. The total uses only cases that every column has, so that all are compared on the same work.
 */
export function summarize(results) {
  const columns = new Map();
  for (const r of results) {
    const key = `${r.name} ${r.model ?? "?"}`;
    const c = columns.get(key) ?? { name: r.name, model: r.model ?? "?", runs: [], failed: 0 };
    c.runs.push(...r.runs.filter((x) => !x.error));
    c.failed += r.runs.filter((x) => x.error).length;
    columns.set(key, c);
  }
  const list = [...columns.values()];
  const cases = [...new Set(list.flatMap((c) => c.runs.map((x) => x.case)))].sort();
  const common = cases.filter((k) => list.every((c) => !c.runs.length || c.runs.some((x) => x.case === k)));
  for (const c of list) {
    const per = common.map((k) => c.runs.filter((x) => x.case === k)).filter((l) => l.length);
    c.score = per.length ? mean(per, (l) => mean(l, (x) => x.score)) : null;
    c.usd = per.length ? mean(per, (l) => mean(l, (x) => x.usd)) : null;
  }
  return { columns: list, cases, common };
}

/** Tokens are not in the report of the command, so cost stands for them: the model is the same for all. */
function show(input) {
  const { columns: results, cases, common } = summarize(input);
  const cell = (score, usd) => (score === null ? "-" : `${(100 * score).toFixed(0).padStart(4)}%  $${usd.toFixed(2)}`).padStart(16);
  const line = (label, f) => console.log([label.padEnd(24), ...results.map(f)].join(""));
  line("mean score, mean cost", (r) => r.name.padStart(16));
  line("model", (r) => r.model.replace("claude-", "").padStart(16));
  for (const c of cases) line(c, (r) => { const l = r.runs.filter((x) => x.case === c); return l.length ? cell(mean(l, (x) => x.score), mean(l, (x) => x.usd)) : cell(null); });
  line(`ALL (${common.length} shared cases)`, (r) => cell(r.score, r.usd));
  line("perfect runs", (r) => `${r.runs.filter((x) => x.score === 1).length}/${r.runs.length}`.padStart(16));
  line("left out (errors)", (r) => String(r.failed).padStart(16));
  line("seconds", (r) => mean(r.runs, (x) => x.seconds).toFixed(0).padStart(16));
  const traced = (l) => l.filter((x) => x.used);
  const share = (l, f) => (l.length ? `${l.filter(f).length}/${l.length}` : "-").padStart(16);
  console.log(["called the shell".padEnd(24), ...results.map((r) => share(traced(r.runs), (x) => x.used.shell > 0))].join(""));
  console.log("\nOwn skill started, by case (from the traces)");
  for (const c of cases) console.log([c.padEnd(24), ...results.map((r) => share(traced(r.runs.filter((x) => x.case === c)), (x) => x.used.ownSkill))].join(""));
  console.log("\nMissed, by grader");
  const graders = [...new Set(results.flatMap((r) => r.runs.flatMap((x) => Object.keys(x.checks).map((g) => `${x.case}/${g}`))))];
  for (const g of graders) {
    const cells = results.map((r) => { const l = r.runs.filter((x) => g.startsWith(`${x.case}/`)); return `${l.filter((x) => !x.checks[g.slice(x.case.length + 1)]).length}/${l.length}`; });
    if (cells.some((c) => !c.startsWith("0/"))) console.log([g.padEnd(56), ...cells.map((c) => c.padStart(7))].join(""));
  }
}

/**
 * Removes the folder of a run that --keep-temp kept. The command locks a part of it, so this can fail.
 * A failed cleanup must never cost the results, so it only answers whether it worked.
 */
export function discard(folder) {
  try { fs.rmSync(folder, { recursive: true, force: true }); return true; } catch { return false; }
}

/** The folder of a set of cases and the names of its cases. */
export function casesOf(set) {
  if (!Object.hasOwn(SETS, set)) throw new Error(`no set ${set}`);
  const dir = SETS[set];
  return { dir, cases: fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, "case.yaml"))) };
}

/**
 * Copies a plugin to `target`. "folder+overlay" copies the folder and then the overlay, whose files win.
 * File by file, because fs.cpSync of Node.js 22 on Windows fails to overwrite a file in a path with letters such as "ử".
 */
export function overlayPlugin(target, spec) {
  const copy = (from, to) => {
    fs.mkdirSync(to, { recursive: true });
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      if (/^(\.git|node_modules|evals|evals-holdout|evals-factory|evals-factory-hard)$/.test(e.name)) continue;
      const source = path.join(from, e.name), aim = path.join(to, e.name);
      if (fs.statSync(source).isDirectory()) copy(source, aim); else fs.copyFileSync(source, aim);
    }
  };
  for (const from of spec.split("+")) copy(path.resolve(from), target);
}

/** Names of the skills a plugin brings: its folders under skills/ or the paths its manifest lists. */
function skillNames(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, ".claude-plugin/plugin.json"), "utf8"));
  const roots = [].concat(manifest.skills ?? "./skills").map((s) => path.join(dir, s));
  const found = (d) => !fs.existsSync(d) ? [] : fs.existsSync(path.join(d, "SKILL.md")) ? [path.basename(d)]
    : fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).flatMap((e) => found(path.join(d, e.name)));
  return { plugin: manifest.name, names: [...new Set(roots.flatMap(found))] };
}

function run() {
  if (v.show.length) return show(v.show.flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8"))));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "forge-compare-"));
  const { dir: source, cases: all } = casesOf(v.set);
  for (const c of v.case) if (!all.includes(c)) throw new Error(`no case ${c}`);
  const results = v.fill && v.out && fs.existsSync(v.out) ? JSON.parse(fs.readFileSync(v.out, "utf8")) : [];
  let stopped = false, kept = 0;
  for (const spec of v.plugin) {
    const [name, from] = spec.split("=");
    const have = (c) => results.filter((r) => r.name === name && r.model === v.model).flatMap((r) => r.runs).filter((x) => x.case === c && !x.error).length;
    // one call of the command for each number of runs that is still missing
    const todo = new Map();
    for (const c of v.case.length ? v.case : all) { const n = Number(v.runs) - (v.fill ? have(c) : 0); if (n > 0) todo.set(n, [...(todo.get(n) ?? []), c]); }
    for (const [n, cases] of todo) {
      if (stopped) break;
      const dir = path.join(base, `${n}`, name);
      if (from) overlayPlugin(dir, from);
      else { fs.mkdirSync(path.join(dir, ".claude-plugin"), { recursive: true }); fs.writeFileSync(path.join(dir, ".claude-plugin/plugin.json"), JSON.stringify({ name, version: "0.0.0" })); }
      for (const c of cases) {
        fs.cpSync(path.join(source, c), path.join(dir, SUITE, c), { recursive: true });
        const graders = path.join(dir, SUITE, c, "graders");
        for (const g of fs.readdirSync(graders)) if (/^arm: with-only$/m.test(fs.readFileSync(path.join(graders, g), "utf8"))) fs.rmSync(path.join(graders, g));
      }
      const json = path.join(base, `${name}-${n}.json`);
      const evalDir = process.platform === "win32" ? dir.replace(/\\/g, "/") : dir;
      const done = spawnSync(process.env.CLAUDE_BIN || "claude", ["plugin", "eval", evalDir, "--eval-dir", SUITE, "--ablation", "none", "--runs", String(n), "-j", v.jobs, "--scaffold", "--trust-plugin", "--no-publish",
        "--keep-temp", "--allow-tools", "Write", "Edit", ...(v["no-shell"] ? [] : ["Bash"]), "--model", v.model, "--judge-model", v.judge, "--max-cost-usd", v["max-usd"], "--json", json], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
      if (!fs.existsSync(json)) throw new Error(`${name}: ${done.stderr || done.stdout}`);
      const report = JSON.parse(fs.readFileSync(json, "utf8"));
      const own = skillNames(dir);
      /** Reads the trace of a run, then removes the folder that --keep-temp kept for it. */
      const used = (r) => {
        if (!r.tracePath) return null;
        const u = usageOf(r.tracePath, dir);
        const temp = path.dirname(path.dirname(r.tracePath));
        if (/^claude-eval-/.test(path.basename(temp)) && !discard(temp)) kept++;
        return u && { ...u, ownSkill: ownSkill(u.skills, own.plugin, own.names) };
      };
      const runs = report.cases.flatMap((c) => Object.values(c.arms.with ?? Object.values(c.arms)[0]).map((r) => ({ case: c.name, score: r.score ?? 0, usd: r.costUsd ?? 0, seconds: r.durationSeconds ?? 0, turns: r.turns ?? 0, error: r.error ?? null, used: used(r),
        checks: Object.fromEntries((r.graders ?? []).map((g) => [g.name, g.passed])), notes: Object.fromEntries((r.graders ?? []).filter((g) => !g.passed).map((g) => [g.name, String(g.evidence ?? g.explanation).slice(0, 3000)])) })));
      results.push({ name, version: report.suite.plugins?.[0]?.version ?? null, claude: report.claudeVersion, model: v.model, partial: report.partial, spent: report.costUsd, runs });
      const failed = runs.filter((x) => x.error);
      stopped = failed.some((x) => /usage|limit|credit/i.test(String(x.error)));
      process.stderr.write(`${name}: ${runs.length - failed.length} runs, $${report.costUsd.toFixed(2)}${failed.length ? `, ${failed.length} failed: ${String(failed[0].error).slice(0, 140)}` : ""}${report.partial ? ", stopped at the ceiling" : ""}\n`);
      if (v.out) fs.writeFileSync(v.out, `${JSON.stringify(results, null, 1)}\n`);
    }
  }
  if (stopped) process.stderr.write("Stopped at a usage limit. Run the same command with --fill when it resets.\n");
  if (kept) process.stderr.write(`${kept} run folders with a locked part stay in the temporary folder of the system.\n`);
  show(results);
  discard(base);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
