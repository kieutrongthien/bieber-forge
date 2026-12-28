// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// SessionStart: puts rules.md into the session. A skill has to be chosen by the model, and small models rarely do.
// This text is simply there. Switched off for one machine with BIEBER_FORGE=off, and for one project with
// "rules": false in .claude/forge.json or forge.local.json. Whatever goes wrong here must not disturb a session.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readConfig, readInput } from "../templates/hooks/forge-common.mjs";

try {
  const dir = readInput().cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  if (!/^(off|0|false)$/i.test(process.env.BIEBER_FORGE ?? "") && readConfig(dir).rules !== false) {
    const additionalContext = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "rules.md"), "utf8").trim();
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } }));
  }
} catch { /* the session goes on without the rules */ }
