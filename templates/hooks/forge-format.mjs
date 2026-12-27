// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
//
// Formats each file the agent edits. Commands: "format" in .claude/forge.json.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { projectRoot, readConfig, readInput, windows } from "./forge-common.mjs";

const file = readInput().tool_input?.file_path;
if (!file || !fs.existsSync(file)) process.exit(0);
const real = fs.realpathSync.native(file);
const root = projectRoot(path.dirname(real));
const rel = path.relative(root, real);
if (rel.startsWith("..") || path.isAbsolute(rel)) process.exit(0);
if (windows && /["%!^&|<>]/.test(real)) process.exit(0);

/** A tool installed in the project is started directly: faster than npx, and nothing is ever downloaded. */
function find(name) {
  for (let dir = path.dirname(real); ; dir = path.dirname(dir)) {
    const bin = path.join(dir, "node_modules", ".bin", windows ? `${name}.cmd` : name);
    if (fs.existsSync(bin)) return bin;
    if (dir === root || dir === path.dirname(dir)) return null;
  }
}

for (const { ext, command } of readConfig(root).format ?? []) {
  if (!ext.includes(path.extname(real).slice(1))) continue;
  let words = command.split(/\s+/);
  const npx = words[0] === "npx";
  if (npx) words = words.slice(1).filter((w, i, all) => !(w.startsWith("-") && all.slice(0, i).every((x) => x.startsWith("-"))));
  const local = find(words[0]);
  if (npx && !local) continue; // not installed yet
  const quote = (s) => (windows ? `"${s}"` : s);
  const args = words.slice(1).map((a) => a.replace("{file}", quote(real)));
  // No shell on Linux and macOS: the file name stays one argument. Windows needs one for .cmd files.
  const r = spawnSync(local ? quote(local) : words[0], args, { cwd: root, encoding: "utf8", shell: windows, timeout: 50000, windowsHide: true });
  if (r.error?.code === "ENOENT") continue;
  if (r.status !== 0) {
    process.stderr.write(`Formatting ${rel} failed (${command}):\n${`${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim().slice(-2000)}\n`);
    process.exit(2);
  }
}
