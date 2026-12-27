// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
//
// Runs the project's check command when the agent wants to stop.
//   passes         -> silent, and the same files are not checked again
//   fails          -> exit code 2: the agent gets the output and goes on working
//   cannot check   -> the user is told. This hook never skips a check in silence
// What was broken before the session is reported to the user, not handed to the agent.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fingerprint, git, locate, projectRoot, readConfig, readInput, say, stateStore, windows } from "./forge-common.mjs";

const TRIES = 3; // in a row, without a change by the agent
const ROUNDS = 10; // in a row, whatever the agent changes
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte|php|java|kt|rs|go|py|rb|cs|swift|dart|c|cc|cpp|gd)$/i;

const input = readInput();
const starting = process.argv.includes("--baseline");
const root = projectRoot(input.cwd);
const place = locate(root);
const config = readConfig(root);
const session = input.session_id ?? "manual";
const check = config.check;

const done = (message) => { if (message && !starting) say(message); process.exit(0); };

if (config.error) done(`${config.error}, so the project check did not run.`);
if (check === false) done();

const store = stateStore(root, place);
const print = fingerprint(root, place, check?.ignore);
if (print.error) done(`${print.error}, so the project check did not run.`);
const state = store.read();
const passed = state.passed ?? [];

if (starting) {
  // Remember what this session found. Unchecked changes stay unchecked: nothing is marked as good here.
  const clean = place && git(place.top, ["status", "--porcelain"]) === "";
  store.update((s) => {
    s.sessions = [...(s.sessions ?? []).filter((x) => x.id !== session), { id: session, start: print.id, clean }].slice(-20);
  });
  process.exit(0);
}

if (!check?.command) {
  if (state.reminded || !print.names.some((f) => CODE.test(f) && !f.startsWith(".claude/"))) done();
  store.update((s) => { s.reminded = true; });
  process.stderr.write(
    "This project has code now, but no check command yet, so nothing stops broken work.\n" +
    "Find or write the one command that proves the project works (types, tests, build) and run it. " +
    "If it passes, set it in .claude/forge.json (or forge.local.json if that is the file in use) as \"check\": { \"command\": \"...\" }. " +
    "If the project is not ready for that, tell the user what is missing. This reminder comes once.\n",
  );
  process.exit(2);
}

const failing = state.failing;
const start = (state.sessions ?? []).find((x) => x.id === session);
const untouched = start?.start === print.id;

if (passed.includes(print.id)) done();
if (untouched && start.clean && !failing) done(); // a fresh checkout nobody has changed
if (untouched && start.reported) done();
const same = failing && (failing.before === print.id || failing.after === print.id);
if (same && failing.over && failing.session === session) done(); // the user was told already

const seconds = check.timeoutSeconds ?? 600;
const command = (windows && check.windows) || check.command;
const result = await run(command, seconds);
const after = fingerprint(root, place, check.ignore);

if (result.code === 0) {
  store.update((s) => {
    // Only the state that was checked counts. Edits made meanwhile are checked at the next stop.
    s.passed = [...(s.passed ?? []).filter((x) => x !== print.id), print.id].slice(-20);
    delete s.failing;
    s.rewrites = after.id === print.id ? 0 : (s.rewrites ?? 0) + 1;
  });
  const rewrites = store.read().rewrites;
  done(rewrites === 3 ? `files keep changing while "${command}" runs. If the check writes them, add them to .gitignore or to "ignore" in .claude/forge.json. Otherwise it runs at every stop.` : null);
}

const fail = (extra) => store.update((s) => {
  s.failing = { before: print.id, after: after.id, session, ...extra };
  const own = (s.sessions ?? []).find((x) => x.id === session);
  if (own && untouched) { own.reported = true; own.broken = true; }
});

if (result.timedOut) {
  fail({ tries: TRIES, rounds: 0, over: true });
  done(`"${command}" did not finish in ${seconds} seconds and was stopped. The work is NOT verified.`);
}
if (untouched) {
  fail({ tries: 0, rounds: 0, over: true });
  done(`"${command}" fails, and it did before this session changed anything. The project is NOT verified.`);
}

const goingOn = failing?.session === session && !failing.over;
const tries = goingOn && same ? failing.tries + 1 : 1;
const rounds = goingOn ? failing.rounds + 1 : 1;
const limit = start?.broken ? 2 : TRIES;
if (tries >= limit || rounds >= ROUNDS) {
  fail({ tries, rounds, over: true });
  done(`"${command}" still fails after ${rounds} attempt${rounds > 1 ? "s" : ""}. The work is NOT verified.`);
}
fail({ tries, rounds, over: false });
process.stderr.write(
  `The project check failed: ${command}\n` +
  "Fix the cause, then finish. Do not weaken, skip or delete a check to make it pass. " +
  (start?.broken ? "It already failed when this session began. If your change is not the cause, say so and stop. " : "") +
  "If the failure is not from this work, or needs the user (credentials, a service that is down), say so plainly instead of working around it.\n" +
  result.output,
);
process.exit(2);

async function run(line, limitSeconds) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forge-run-"));
  const files = ["out", "err"].map((n) => path.join(dir, n));
  const handles = files.map((f) => fs.openSync(f, "w"));
  // Output goes to files, so a process left behind by the check cannot keep this hook waiting.
  const child = spawn(line, { cwd: root, shell: true, stdio: ["ignore", ...handles], detached: !windows, windowsHide: true, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" } });
  const kill = (signal) => {
    if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    else try { process.kill(-child.pid, signal); } catch { /* already gone */ }
  };
  const clean = () => { try { handles.forEach((h) => fs.closeSync(h)); } catch { /* closed */ } fs.rmSync(dir, { recursive: true, force: true }); };
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => { kill("SIGKILL"); clean(); process.exit(1); });

  const exit = new Promise((resolve) => { child.on("error", () => resolve(127)); child.on("exit", (code) => resolve(code ?? 1)); });
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve("late"), limitSeconds * 1000); });
  let code = await Promise.race([exit, late]);
  clearTimeout(timer);
  const timedOut = code === "late";
  if (timedOut) {
    kill("SIGTERM");
    await Promise.race([exit, new Promise((r) => setTimeout(r, 2000))]);
    kill("SIGKILL"); // the whole group, also what ignored the first signal
    code = 1;
  }
  const output = ["output", "errors"].map((title, i) => section(title, files[i])).join("");
  clean();
  return { code, timedOut, output };
}

/** The end of a log, short enough for the agent to read all of it. */
function section(title, file) {
  const size = fs.statSync(file).size;
  const length = Math.min(size, 6000);
  const buffer = Buffer.alloc(length);
  const h = fs.openSync(file, "r");
  fs.readSync(h, buffer, 0, length, size - length);
  fs.closeSync(h);
  // eslint-disable-next-line no-control-regex
  const lines = buffer.toString("utf8").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").trim().split("\n").slice(-60).map((l) => (l.length > 500 ? `${l.slice(0, 500)}...` : l));
  return lines.join("").trim() ? `\n--- ${title}${size > length ? " (end)" : ""} ---\n${lines.join("\n")}\n` : "";
}
