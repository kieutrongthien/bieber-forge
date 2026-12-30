// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Puts a draft in place of .claude/HANDOFF.md and removes the draft. Claude Code asks before it writes below .claude/,
// and a headless session cannot answer, so the handoff stayed out of date. This script writes that one file and nothing else.
//
//   node handoff.mjs --from <draft.md> [--dir <project>]
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { git, main, readText } from "./lib.mjs";

const MAX_LINES = 80;

main(() => {
  const { values: v } = parseArgs({ options: { from: { type: "string" }, dir: { type: "string", default: "." } } });
  if (!v.from) throw new Error("--from <draft.md> is required");
  const dir = path.resolve(v.dir);
  const draft = path.resolve(dir, v.from);
  const target = path.join(dir, ".claude", "HANDOFF.md");
  if (path.relative(draft, target) === "") throw new Error("--from is the handoff itself. Write the draft to another file");
  const text = readText(draft);
  if (text === null) throw new Error(`there is no draft at ${draft}`);
  if (git(path.dirname(draft), "ls-files", "--error-unmatch", "--", path.basename(draft)) !== null) throw new Error(`${v.from} is a file of the project, not a draft. The draft is removed, so write a new file`);
  if (!/^State:\s*(active|blocked|milestone_demo|idle)\b/m.test(text)) throw new Error("the draft needs a line State: active, blocked, milestone_demo or idle");
  if (text.includes("[FILL:")) throw new Error("the draft still has a [FILL: ...] placeholder");
  const lines = text.trimEnd().split("\n").length;
  if (lines > MAX_LINES) throw new Error(`the draft has ${lines} lines, and the limit is ${MAX_LINES}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  fs.rmSync(draft);
  process.stdout.write(`Wrote ${target}\n`);
});
