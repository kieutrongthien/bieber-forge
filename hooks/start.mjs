// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// SessionStart: puts the rules into the session, and remembers which files were already changed before it.
// A skill has to be chosen by the model, and small models rarely do. This text is simply there.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readInput } from "../templates/hooks/forge-common.mjs";
import { baseline, memory, off } from "./changes.mjs";

const input = readInput();
const dir = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
if (!off(dir, "rules")) {
  const additionalContext = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "rules.md"), "utf8").trim();
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } }));
}
try {
  const store = memory(input.session_id);
  if (input.source !== "compact" && !store.read()?.base) store.write({ base: baseline(dir) });
} catch { /* without a memory the second look compares with the last commit */ }
