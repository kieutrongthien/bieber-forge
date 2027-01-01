// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
//
// Lets Codex and Antigravity use the same hooks as Claude Code. Each has its own names for tools and its own way to
// answer. This file reads their input into one form, asks the hook, and says the answer in their language.
//
//   node forge-host.mjs <codex|antigravity> <start|guard|format|check>
//
// Both tools let a call through when a hook crashes. So nothing here may crash: what cannot be read is said aloud.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { locate, matcher, projectRoot, readConfig, readInput, stateStore } from "./forge-common.mjs";
import { inspectToolCall } from "./forge-guard.mjs";
import { openWork } from "./forge-status.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const text = (v) => (typeof v === "string" ? v : "");
/** The first of these fields that holds text. Undefined means that the tool has changed its input. */
const pick = (o, ...names) => names.map((n) => o?.[n]).find((v) => typeof v === "string");

/** The files of a Codex patch, each with the lines that it adds. */
export function readPatch(patch) {
  const files = [];
  for (const line of text(patch).split(/\r?\n/)) {
    const head = line.match(/^\*\*\* (Add|Update|Delete) File: (.+)$/);
    if (head) { files.push({ kind: head[1].toLowerCase(), file: head[2].trim(), added: [] }); continue; }
    const moved = line.match(/^\*\*\* Move to: (.+)$/);
    if (moved && files.length) { files.push({ kind: "update", file: moved[1].trim(), added: files.at(-1).added }); continue; }
    if (line.startsWith("+") && files.length) files.at(-1).added.push(line.slice(1));
  }
  return files.map((f) => ({ ...f, added: f.added.join("\n") }));
}

/**
 * The input of either tool in the form that Claude Code uses.
 * `calls` holds one entry for each file or command. `unread` says that a known tool came with fields nobody knows.
 */
export function normalize(host, input) {
  if (host === "codex") {
    const base = { session: text(input.session_id), cwd: text(input.cwd), event: text(input.hook_event_name) };
    const name = text(input.tool_name);
    const command = pick(input.tool_input, "command", "input", "patch");
    if (name === "Bash" || name === "PowerShell") return { ...base, calls: command === undefined ? [] : [{ tool_name: name, tool_input: { command } }], unread: command === undefined };
    if (/^(apply_patch|Edit|Write)$/.test(name)) {
      const files = readPatch(command);
      return { ...base, calls: files.map((f) => ({ tool_name: "Write", kind: f.kind, tool_input: { file_path: f.file, content: f.added } })), unread: files.length === 0 };
    }
    return { ...base, calls: [], unread: false };
  }
  const call = input.toolCall ?? {};
  const args = call.args && typeof call.args === "object" ? call.args : {};
  const base = { session: text(input.conversationId), cwd: pick(args, "Cwd") || text(input.cwd) || text(input.workspacePaths?.[0]), event: text(input.hookEventName) };
  const name = text(call.name);
  // The second name of each is the one that older versions used.
  const file = pick(args, "Path", "TargetFile", "AbsolutePath");
  const one = (tool_name, tool_input, known) => ({ ...base, calls: known ? [{ tool_name, tool_input }] : [], unread: !known });
  if (name === "run_command") { const command = pick(args, "CommandLine"); return one("Bash", { command }, command !== undefined); }
  if (name === "read_file" || name === "view_file") return one("Read", { file_path: file }, file !== undefined);
  if (name === "write_file" || name === "write_to_file") return one("Write", { file_path: file, content: pick(args, "Content", "CodeContent") ?? "" }, file !== undefined);
  if (/^(edit_file|replace_file_content|multi_replace_file_content)$/.test(name)) return one("Edit", { file_path: file, new_string: pick(args, "Replacement", "ReplacementContent") ?? JSON.stringify(args.ReplacementChunks ?? "") }, file !== undefined);
  return { ...base, calls: [], unread: false };
}

const answer = (value) => process.stdout.write(JSON.stringify(value));

/** Runs one of the hooks for Claude Code with the input it knows. */
function runHook(root, host, file, input, args = []) {
  const r = spawnSync(process.execPath, [path.join(HERE, file), ...args], { cwd: root, encoding: "utf8", input: JSON.stringify(input), maxBuffer: 1 << 26, windowsHide: true, env: { ...process.env, CLAUDE_PROJECT_DIR: root, FORGE_TOOL: process.env.FORGE_TOOL || host } });
  let message = "";
  try { message = JSON.parse(r.stdout).systemMessage ?? ""; } catch { /* it had nothing to say */ }
  if (r.error || ![0, 2].includes(r.status)) message = `bieber-forge: ${file} could not run (${r.error?.message ?? `exit code ${r.status}`}), so nothing was checked.`;
  return { stop: r.status === 2, reason: text(r.stderr).trim(), message };
}

const edits = (n) => n.calls.filter((c) => /^(Write|Edit)$/.test(c.tool_name));
const target = (root, n, call) => path.resolve(n.cwd || root, call.tool_input.file_path);
const hostStore = (root) => stateStore(root, locate(root), ".host.json");

/** The project folder that a file belongs to. It is another one when the agent edits in a worktree from outside. */
function folderOf(file) {
  let dir = path.dirname(file);
  while (!fs.existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  return projectRoot(dir);
}

/** Both tools report the folder of the session, never the one of an edit. So the worktrees are remembered for the check. */
function remember(host, root, n) {
  for (const tree of new Set(edits(n).map((c) => folderOf(target(root, n, c))))) {
    if (tree === root || (hostStore(root).read().trees ?? []).some((t) => t.session === n.session && t.tree === tree)) continue;
    runHook(tree, host, "forge-check.mjs", { session_id: n.session || "manual", cwd: tree }, ["--baseline"]);
    hostStore(root).update((s) => { s.trees = [...(s.trees ?? []), { session: n.session, tree }].slice(-20); });
  }
}

function guard(host, root, config, n) {
  const deny = (reason) => answer(host === "codex"
    ? { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }
    : { decision: "deny", reason });
  for (const call of n.calls) {
    const r = inspectToolCall({ ...call, cwd: n.cwd || root }, config.error ? {} : config, root);
    if (r.blocked) return deny(`bieber-forge guard blocked [${r.rule}]: ${r.message}`);
  }
  if (n.unread && config.guard !== false) {
    const reason = "bieber-forge: the guard cannot read this kind of tool call, so it did not look for secrets. Update Bieber Forge.";
    return answer(host === "codex" ? { systemMessage: reason } : { decision: "force_ask", reason });
  }
  // Codex has no way to ask from here. The gate in git asks for a person's yes there.
  const red = Array.isArray(config.redZone) ? matcher(config.redZone.filter((p) => typeof p === "string" && p.trim())) : () => false;
  const hit = host === "antigravity" && edits(n).find((c) => { const file = real(target(root, n, c)); return red(path.relative(folderOf(file), file).split(path.sep).join("/")); });
  remember(host, root, n);
  // Antigravity skips a plain "ask" when edits are accepted automatically. Seen in a session on 2 January 2027.
  if (hit) return answer({ decision: "force_ask", reason: `${hit.tool_input.file_path} is in the red zone of this project: each change needs the yes of a person.` });
  return answer({});
}

function format(host, root, n) {
  const failed = [];
  for (const call of edits(n).filter((c) => c.kind !== "delete")) {
    const r = runHook(root, host, "forge-format.mjs", { tool_input: { file_path: target(root, n, call) } });
    if (r.stop) failed.push(r.reason); else if (r.message) failed.push(r.message);
  }
  if (!failed.length) return answer({});
  // In Antigravity this takes the place of the result, which the hook never sees. So it says that the edit is there.
  return answer(host === "codex" ? { decision: "block", reason: failed.join("\n") } : { overwriteResult: `The edit was made. ${failed.join("\n")}` });
}

function check(host, root, input, n) {
  // The user stopped it, or it ran out of something. Going on is not what anybody wants then.
  if (host === "antigravity" && /^(USER_CANCELED|ERROR|MAX_)/.test(text(input.terminationReason))) return answer({});
  const trees = (hostStore(root).read().trees ?? []).filter((t) => t.session === n.session && fs.existsSync(t.tree)).map((t) => t.tree);
  let r = { message: "" };
  for (const dir of new Set([projectRoot(n.cwd || root), ...trees])) {
    const one = runHook(root, host, "forge-check.mjs", { session_id: n.session || "manual", cwd: dir });
    const where = dir === root ? "" : `In ${dir}: `;
    if (one.stop) { r = { ...one, reason: where + one.reason }; break; }
    if (one.message) r = { message: [r.message, where + one.message].filter(Boolean).join("\n") };
  }
  if (r.stop) return answer(host === "codex" ? { decision: "block", reason: r.reason } : { decision: "continue", reason: r.reason });
  if (!r.message) return answer({});
  if (host === "codex") return answer({ systemMessage: r.message });
  // Antigravity has no message to the user at this point, so the agent passes it on. Each message once in a session.
  const store = hostStore(root);
  const key = `${n.session}\n${r.message}`;
  if ((store.read().told ?? []).includes(key)) return answer({});
  store.update((s) => { s.told = [...(s.told ?? []), key].slice(-20); });
  return answer({ decision: "continue", reason: `Tell the user this, in their language, and then stop. Change nothing: ${r.message}` });
}

function start(host, root, config, n) {
  if (config.check !== false) runHook(root, host, "forge-check.mjs", { session_id: n.session || "manual", cwd: n.cwd || root }, ["--baseline"]);
  let context = "";
  try { context = config.handoff === false ? "" : openWork(root, { max: 1000 }); } catch { /* the session goes on without it */ }
  if (!context) return answer({});
  return answer(host === "codex" ? { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context } } : { injectSteps: [{ systemMessage: { systemMessage: context } }] });
}

function main() {
  const [host, what] = process.argv.slice(2);
  try {
    const input = readInput();
    const n = normalize(host, input);
    // This file lies in the project that it guards. Neither tool says which folder that is.
    const root = real(path.resolve(HERE, "../.."));
    process.env.CLAUDE_PROJECT_DIR = root;
    const config = readConfig(root);
    if (what === "guard") guard(host, root, config, n);
    else if (what === "format") format(host, root, n);
    else if (what === "check") check(host, root, input, n);
    else if (what === "start") start(host, root, config, n);
    else throw new Error(`unknown hook "${what}"`);
  } catch (e) {
    const reason = `bieber-forge: this hook failed and checked nothing (${e.message}).`;
    answer(host === "codex" ? { systemMessage: reason } : what === "guard" ? { decision: "force_ask", reason } : what === "format" ? {} : what === "check" ? { decision: "stop", reason } : { injectSteps: [{ systemMessage: { systemMessage: reason } }] });
  }
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) main();
