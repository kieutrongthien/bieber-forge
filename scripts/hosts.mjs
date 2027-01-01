// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// The files that let Codex and Antigravity run the hooks of a project and use the reviewer.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { git, readJson, readText } from "./lib.mjs";

const PLUGIN = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const HOSTS = ["codex", "antigravity"];
export const HOST_FILES = {
  codex: [".codex/hooks.json", ".codex/agents/bieber-forge-reviewer.toml"],
  antigravity: [".agents/hooks.json", ".agents/agents/bieber-forge-reviewer.md"],
};
const OURS = /forge-host\.mjs/;
const NAME = "bieber-forge";

function reviewer() {
  const [, front, body] = readText(path.join(PLUGIN, "agents/reviewer.md")).replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  return { description: front.match(/^description:\s*(.+)$/m)[1], body: body.trim() };
}

/** What the project wants to run, as [event, hook, matcher, seconds]. */
function wanted(host, config) {
  // Antigravity had other names for its tools before. A matcher with a name that is gone would be silent.
  const check = config.check === false ? [] : [["Stop", "check", null, (config.check?.timeoutSeconds ?? 600) + 60]];
  const edits = host === "codex" ? "^apply_patch$" : "^(write_file|edit_file|write_to_file|replace_file_content|multi_replace_file_content)$";
  const calls = host === "codex" ? "^(Bash|apply_patch)$" : "^(run_command|read_file|write_file|edit_file|view_file|write_to_file|replace_file_content|multi_replace_file_content)$";
  return [
    ["SessionStart", "start", host === "codex" ? "startup|clear" : null, 60],
    ...(config.guard === false ? [] : [["PreToolUse", "guard", calls, 15]]),
    ...(config.format?.length ? [["PostToolUse", "format", edits, 60]] : []),
    ...check,
  ];
}

function codexHooks(old, config, prefix) {
  const value = old ?? {};
  for (const [event, groups] of Object.entries(value.hooks ?? {})) {
    const kept = groups.map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !OURS.test(h.command ?? "")) })).filter((g) => g.hooks.length);
    if (kept.length) value.hooks[event] = kept; else delete value.hooks[event];
  }
  if (config) for (const [event, hook, matcher, timeout] of wanted("codex", config)) {
    const file = `${prefix}.claude/hooks/forge-host.mjs`;
    // Codex starts a hook in the folder of the session, which may be a folder inside the project.
    ((value.hooks ??= {})[event] ??= []).push({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command: `node "$(git rev-parse --show-toplevel)/${file}" codex ${hook}`, commandWindows: `node "${file}" codex ${hook}`, timeout }] });
  }
  if (value.hooks && !Object.keys(value.hooks).length) delete value.hooks;
  return value;
}

function antigravityHooks(old, config) {
  const { [NAME]: _, ...value } = old ?? {};
  if (!config) return value;
  const entry = {};
  for (const [event, hook, matcher, timeout] of wanted("antigravity", config)) {
    // Commands start from the folder that hooks.json lies in.
    const handler = { type: "command", command: `node ../.claude/hooks/forge-host.mjs antigravity ${hook}`, timeout };
    (entry[event] ??= []).push(matcher ? { matcher, hooks: [handler] } : handler);
  }
  return { ...value, [NAME]: entry };
}

/** Each file of a host with its new content, or null when it should go. What others put there stays. */
export function hostFiles(dir, host, config) {
  const [hooks, agent] = HOST_FILES[host];
  const old = readJson(path.join(dir, hooks));
  const prefix = (git(dir, "rev-parse", "--show-prefix") ?? "").trim();
  const next = host === "codex" ? codexHooks(structuredClone(old), config, prefix) : antigravityHooks(old, config);
  const list = [{ file: hooks, value: Object.keys(next).length ? next : null }];
  const r = reviewer();
  const note = "Written by Bieber Forge (apply.mjs --host). Changes here are lost.";
  const text = host === "codex"
    ? `# ${note}\nname = "bieber-forge-reviewer"\ndescription = ${JSON.stringify(r.description)}\ndeveloper_instructions = '''\n${r.body}\n'''\n`
    : `---\nname: bieber-forge-reviewer\ndescription: ${r.description}\ntools:\n  - read_file\n  - run_command\n---\n<!-- ${note} -->\n\n${r.body}\n`;
  list.push({ file: agent, text: config ? text : null });
  return list.filter((f) => f.value || f.text || fs.existsSync(path.join(dir, f.file)));
}
