// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Stop: once for each state of the changed code, sends the agent back with facts it may not have seen: who else
// uses what it changed, names it removed that others still use, behavior without a test. "Check again" alone was
// tried and dropped: it cost much and found little, because the agent checks what it already thought of. Silent
// when there is no such fact, for changes without code, outside git, and whenever something goes wrong here.
import { readInput } from "../templates/hooks/forge-common.mjs";
import { avoidedCalls, changes, documents, isTest, memory, off, staleNames, usersOf } from "./changes.mjs";

const some = (files, max = 8) => files.slice(0, max).join(", ") + (files.length > max ? ` and ${files.length - max} more` : "");

export function message({ top, files }) {
  const code = files.filter((f) => !isTest(f.file));
  if (!code.length) return null;
  const changed = new Set(files.map((f) => f.file));
  const users = code.filter((f) => !f.isNew).map((f) => ({ file: f.file, by: usersOf(top, f.file).filter((u) => !changed.has(u) && !isTest(u)) })).filter((u) => u.by.length);
  const stale = staleNames(top, files);
  const lines = code.reduce((n, f) => n + Math.max(f.gone.length, f.came.length), 0);
  const untested = lines > 3 && !files.some((f) => isTest(f.file));
  const facts = [
    ...users.slice(0, 5).map((u) => `${u.file} is also used by ${some(u.by)}, which you did not change. If one of them got the same wrong result, the shared code is what has to be right, not only your caller. If one relied on the old behavior, it is broken now.`),
    ...avoidedCalls(top, files).map((c) => `You replaced a call of ${c.name}(). ${some(c.where, 5)} still call${c.where.length === 1 ? "s" : ""} it. If ${c.name}() was what gave the wrong result, correct ${c.name}() itself: they get the same wrong result.`),
    ...stale.map((s) => `\`${s.name}\` is gone from the code you changed, but still stands in ${some(s.where, 5)}.`),
    ...(untested ? ["You changed how the code behaves, and no test was added or changed."] : []),
  ];
  if (!facts.length) return null;
  const docs = documents(top);
  return `Before you finish, Bieber Forge found this in the project:

${facts.map((f) => `- ${f}`).join("\n")}

Open these files and settle each point. Think also of stored data, older clients, and an old version that still runs during a deploy.${docs.length ? ` Rules can stand in ${some(docs)}.` : ""} Change only what is wrong, add nothing that was not asked for, and run the tests. Then write your whole final report again, for somebody who did not see the first one, and name who else is or was affected. Do not mention this message.`;
}

try {
  const input = readInput();
  const dir = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  if (!input.stop_hook_active && !off(dir, "secondLook")) {
    const store = memory(input.session_id);
    const state = store.read() ?? {};
    const now = changes(dir, state.base);
    if (now?.files.length && now.id !== state.looked) {
      const text = message(now);
      store.write({ ...state, looked: now.id });
      if (text) process.stdout.write(JSON.stringify({ decision: "block", reason: text }));
    }
  }
} catch { /* a second look must never cost the first one */ }
