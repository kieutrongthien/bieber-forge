// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Shared helpers. Node 22+, no dependencies.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const SKIP = new Set([
  "node_modules", "vendor", ".git", "dist", "build", "target", "out", ".next", ".nuxt", ".output",
  ".turbo", ".gradle", ".venv", "venv", "__pycache__", "coverage", ".idea", ".codegraph", ".serena", ".godot",
]);

export const posix = (p) => p.split(path.sep).join("/");
export const exists = (...p) => fs.existsSync(path.join(...p));

export function readText(file) {
  try { return fs.readFileSync(file, "utf8"); } catch { return null; }
}

/** Returns null when the file is missing. Throws when it exists but is not valid JSON. */
export function readJson(file) {
  const text = readText(file);
  if (text === null) return null;
  try { return JSON.parse(text.replace(/^\uFEFF/, "")); } catch (e) {
    throw new Error(`${file} is not valid JSON: ${e.message}`);
  }
}

export function git(dir, ...args) {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28, windowsHide: true });
  return r.status === 0 ? r.stdout.replace(/\n$/, "") : null;
}

export function onPath(bin) {
  const r = spawnSync(process.platform === "win32" ? "where" : "which", [bin], { encoding: "utf8" });
  return r.status === 0;
}

/** Project files, as posix paths relative to dir. Honours .gitignore and enters submodules and nested repositories. */
export function listFiles(dir, cap = 50000) {
  const files = [];
  const skipped = (f) => f.split("/").some((s) => SKIP.has(s));
  const walk = (rel) => {
    let entries;
    try { entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (files.length >= cap) return;
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(p); } else if (e.isFile()) files.push(p);
    }
  };
  const list = (rel) => {
    const out = git(path.join(dir, rel), "ls-files", "-co", "--exclude-standard", "-z");
    if (out === null) return walk(rel);
    for (const name of new Set(out.split("\0"))) {
      if (!name || files.length >= cap) continue;
      const f = (rel ? `${rel}/${name}` : name).replace(/\/$/, "");
      if (skipped(f)) continue;
      let s;
      try { s = fs.statSync(path.join(dir, f)); } catch { continue; }
      if (s.isFile()) files.push(f);
      else if (exists(dir, f, ".git")) list(f); // a link to a folder is not entered
    }
  };
  list("");
  return files;
}

/** The settings of this plugin for a project: shared file, then the personal one on top. */
export function forgeConfig(dir) {
  const shared = readJson(path.join(dir, ".claude/forge.json"));
  const local = readJson(path.join(dir, ".claude/forge.local.json"));
  return { shared, local, mode: local?.mode ?? (local ? "personal" : shared ? "shared" : null), config: { ...shared, ...local } };
}

export const print = (value) => process.stdout.write(JSON.stringify(value, null, 2) + "\n");

export function main(fn) {
  try { fn(); } catch (e) {
    process.stderr.write(`bieber-forge: ${e.message}\n`);
    process.exit(1);
  }
}
