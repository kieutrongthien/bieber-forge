// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// SessionStart: puts rules.md into the session. A skill has to be chosen by the model, and small models rarely do.
// This text is simply there. Switched off for one machine with BIEBER_FORGE=off, and for one project with
// "rules": false in .claude/forge.json or forge.local.json. When an active .claude/HANDOFF.md exists, appends
// a compact digest (<= 1,000 bytes) unless "handoff": false. Whatever goes wrong here must not disturb a session.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { locate, projectRoot, readConfig, readInput, snapshotStore } from "../templates/hooks/forge-common.mjs";

const MAX_HANDOFF_BYTES = 1000;

const parseField = (text, name) => text.match(new RegExp(`^${name}:\\s*(.+)$`, "mi"))?.[1]?.trim() ?? null;

function parseSection(text, heading, limit = 3) {
  const m = text.match(new RegExp(`^##\\s+${heading}\\s*\\r?\\n([\\s\\S]*?)(?=^##\\s|$)`, "mi"));
  if (!m) return [];
  return m[1].split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^<!--/.test(l)).slice(0, limit);
}

function truncateBytes(text, maxBytes) {
  if (Buffer.byteLength(text, "utf8") <= maxBytes) return text;
  const suffix = "\n...(see .claude/HANDOFF.md)";
  const budget = Math.max(0, maxBytes - Buffer.byteLength(suffix, "utf8"));
  let out = "";
  for (const ch of text) {
    if (Buffer.byteLength(out + ch, "utf8") > budget) break;
    out += ch;
  }
  return out.trimEnd() + suffix;
}

function handoffDigest(root, input) {
  const file = path.join(root, ".claude", "HANDOFF.md");
  if (!fs.existsSync(file)) return "";
  const text = fs.readFileSync(file, "utf8");
  const state = (parseField(text, "State") ?? "").toLowerCase();
  if (!state || state === "idle") return "";

  const lines = [
    "",
    "---",
    "Active Bieber Forge handoff found (.claude/HANDOFF.md). Resume from Exact Next Step after verifying git status. Before finishing, update docs/roadmap.md (mark completed Slice done) and .claude/HANDOFF.md.",
  ];
  for (const key of ["State", "Milestone", "Slice", "Requirements", "Check Status"]) {
    const val = parseField(text, key);
    if (val) lines.push(`${key}: ${val}`);
  }
  try {
    const handoffMtime = fs.statSync(file).mtimeMs;
    const place = locate(root);
    const snap = snapshotStore(root, place).read();
    const matchesCurrentHandoff = snap?.handoffMtime !== undefined && snap.handoffMtime === handoffMtime;
    if (snap?.stale && matchesCurrentHandoff) {
      const detail = Array.isArray(snap.changedSinceHandoff) && snap.changedSinceHandoff.length
        ? snap.changedSinceHandoff.slice(0, 8).join(", ")
        : snap.newerCommit ? `newer commit ${snap.head ?? ""}`.trim() : "working tree changed";
      lines.push(`[STALE HANDOFF] Modified since handoff (${input.source ?? "session"}): ${detail}`);
    }
  } catch { /* ignore snapshot errors */ }

  for (const [heading, label] of [
    ["Exact Next Step", "Next"],
    ["Open PO Questions / Blockers", "Blockers"],
    ["Dead Ends Tried", "Dead ends"],
  ]) {
    const items = parseSection(text, heading, 3);
    if (items.length) lines.push(`${label}: ${items.join(" | ")}`);
  }
  return truncateBytes(lines.join("\n"), MAX_HANDOFF_BYTES);
}

try {
  const input = readInput();
  const dir = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const config = readConfig(dir);
  if (!/^(off|0|false)$/i.test(process.env.BIEBER_FORGE ?? "") && config.rules !== false) {
    const rules = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "rules.md"), "utf8").trim();
    let digest = "";
    if (config.handoff !== false) {
      try {
        const root = fs.existsSync(dir) ? projectRoot(dir) : dir;
        digest = handoffDigest(root, input);
      } catch { /* session continues with rules alone */ }
    }
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: rules + digest } }));
  }
} catch { /* the session goes on without the rules */ }
