// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Finds env and config files that may hold secrets. Returns names of files and keys, never values.
import fs from "node:fs";
import path from "node:path";
import { SKIP, git, listFiles, readText } from "./lib.mjs";

const ENV = /^\.env(\..+)?$/;
const EXAMPLE = /\.(example|sample|template|dist)$/;
const SECRET_KEY = /(SECRET|PASSWORD|PASSWD|TOKEN|PRIVATE_?KEY|API_?KEY|ACCESS_?KEY|CREDENTIAL)/i;

/** Keys that look secret and have a real value. */
function secretKeys(text, pattern) {
  const keys = [];
  for (const m of text.matchAll(pattern)) {
    const value = m[2].trim().replace(/^["']|["']$/g, "");
    if (SECRET_KEY.test(m[1]) && value && !/^(\$\{.*|null|true|false|changeme|secret|password|example.*|x+)$/i.test(value)) keys.push(m[1].trim());
  }
  return keys;
}

export function envFiles(dir) {
  const found = new Set(listFiles(dir).filter((f) => ENV.test(path.posix.basename(f)) && !EXAMPLE.test(f)));
  const look = (rel, depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isFile() && ENV.test(e.name) && !EXAMPLE.test(e.name)) found.add(p);
      else if (e.isDirectory() && depth < 4 && !SKIP.has(e.name)) look(p, depth + 1);
    }
  };
  look("", 0);
  return [...found].sort().map((file) => ({
    file,
    tracked: git(path.dirname(path.join(dir, file)), "ls-files", "--error-unmatch", "--", path.basename(file)) !== null,
    keys: secretKeys(readText(path.join(dir, file)) ?? "", /^\s*(?:export\s+)?([\w.]+)\s*=(.*)$/gm),
  }));
}

/** Spring configuration with a password written into it. */
export function springSecrets(dir, files) {
  return files.filter((f) => /(^|\/)(application|bootstrap)(-[\w-]+)?\.(ya?ml|properties)$/.test(f) && !/(^|\/)(target|test)\//.test(f))
    .map((file) => ({ file, keys: secretKeys(readText(path.join(dir, file)) ?? "", /^[ \t]*([\w.-]+)[ \t]*[:=][ \t]*(\S.*)$/gm) }))
    .filter((x) => x.keys.length);
}

/** Does forge-guard look at every file that Claude Code opens? Setups before 0.9 had it only on writes and commands. */
export function envGuarded(settings, config) {
  if (config?.guard === false) return false;
  return settings.flatMap((s) => s?.hooks?.PreToolUse ?? [])
    .some((g) => (g.hooks ?? []).some((h) => /\/forge-guard\.mjs$/.test(h.args?.[0] ?? "")) && (!g.matcher || g.matcher.split(/[|,]/).some((m) => m.trim() === "Read")));
}

/** A rule that apply.mjs wrote before 0.9 to keep env files unread. */
export const isOldEnvRule = (rule) => /^Read\((\*\*\/\.env(\.local|\.\*\.local|\.production)?|\.\/(.*\/)?\.env(\.[^/()*]+)?)\)$/.test(rule);

/** Does a deny rule such as Read(**\/.env) cover this file? */
export function covered(file, denies) {
  return denies.some((rule) => {
    const m = rule.match(/^Read\((.+)\)$/);
    if (!m) return false;
    const p = m[1].replace(/^\.?\/(?!\/)/, "");
    const re = p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/|\*\*|\*/g, (x) => ({ "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*" })[x]);
    return new RegExp(`^${re}$`).test(file) || (!p.includes("/") && new RegExp(`(^|/)${re}$`).test(file));
  });
}
