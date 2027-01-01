// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// SessionStart: puts rules.md into the session. A skill has to be chosen by the model, and small models rarely do.
// This text is simply there. Switched off for one machine with BIEBER_FORGE=off, and for one project with
// "rules": false in .claude/forge.json or forge.local.json. Independently, when an active .claude/HANDOFF.md
// exists, or unfinished work in docs/work/, appends a compact digest (<= 1,000 bytes) unless "handoff": false. Whatever goes wrong here must not disturb a session.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { locate, projectRoot, readConfig, readInput, snapshotStore } from "../templates/hooks/forge-common.mjs";
import { openWork } from "../templates/hooks/forge-status.mjs";

const MAX_HANDOFF_BYTES = 1000;
const MAX_SECTION_CHARS = 220;

const parseField = (text, name) => text.match(new RegExp(`^${name}:\\s*(.+)$`, "mi"))?.[1]?.trim() ?? null;

function parseSection(text, heading, limit = 3) {
  const m = text.match(new RegExp(`^##\\s+${heading}\\s*\\r?\\n([\\s\\S]*?)(?=^##\\s|$)`, "mi"));
  if (!m) return [];
  return m[1].replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, limit);
}

function capChars(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 3).trimEnd()}...`;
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

function handoffDigest(root, input, config, hasRules) {
  const file = path.join(root, ".claude", "HANDOFF.md");
  if (!fs.existsSync(file)) return "";
  const text = fs.readFileSync(file, "utf8");
  const rawState = parseField(text, "State") ?? "";
  if (!rawState || /\[FILL:/i.test(rawState)) return "";
  const firstToken = rawState.split(/\s+/)[0].toLowerCase();
  if (!firstToken || firstToken === "idle") return "";

  const roadmapRel = config.mode === "personal" ? ".claude/roadmap.md" : "docs/roadmap.md";
  const hasRoadmap = fs.existsSync(path.join(root, roadmapRel));
  // The exact command that apply.mjs allows. A copy of the hook from an older version cannot write.
  const hook = path.join(root, ".claude/hooks/forge-handoff.mjs");
  const canWrite = fs.existsSync(hook) && fs.readFileSync(hook, "utf8").includes('"--from"');
  const finishHint = `Before finishing, update ${hasRoadmap ? `${roadmapRel} (mark completed Slice done) and ` : ""}.claude/HANDOFF.md${canWrite ? ": write HANDOFF.draft.md, then run node .claude/hooks/forge-handoff.mjs --from HANDOFF.draft.md" : "."}`;

  const lines = [
    ...(hasRules ? ["", "---"] : []),
    `Active Bieber Forge handoff found (.claude/HANDOFF.md). Resume from Exact Next Step after verifying git status. ${finishHint}`,
  ];
  for (const key of ["State", "Milestone", "Slice", "Requirements", "Check Status"]) {
    const val = parseField(text, key);
    if (val && !/\[FILL:/i.test(val)) lines.push(`${key}: ${val}`);
  }
  if (input.source === "compact") {
    try {
      const handoffMtime = fs.statSync(file).mtimeMs;
      const place = locate(root);
      const snap = snapshotStore(root, place).read();
      const matchesCurrentHandoff = snap?.handoffMtime !== undefined && snap.handoffMtime === handoffMtime;
      if (snap?.stale && matchesCurrentHandoff) {
        const detail = Array.isArray(snap.changedSinceHandoff) && snap.changedSinceHandoff.length
          ? snap.changedSinceHandoff.slice(0, 8).join(", ")
          : snap.newerCommit ? `newer commit ${snap.head ?? ""}`.trim() : "working tree changed";
        lines.push(`[STALE HANDOFF] Modified since handoff (compact): ${detail}`);
      }
    } catch { /* ignore snapshot errors */ }
  }

  for (const [heading, label] of [
    ["Exact Next Step", "Next"],
    ["Dead Ends Tried", "Dead ends"],
    ["Open PO Questions / Blockers", "Blockers"],
  ]) {
    const items = parseSection(text, heading, 3).filter((l) => !/\[FILL:/i.test(l));
    if (items.length) lines.push(`${label}: ${capChars(items.join(" | "), MAX_SECTION_CHARS)}`);
  }
  return truncateBytes(lines.join("\n"), MAX_HANDOFF_BYTES);
}

try {
  const input = readInput();
  // Antigravity starts the hook in the folder of the plugin, and names the project only in its input.
  const antigravity = process.argv.includes("--antigravity");
  if (antigravity) {
    process.env.CLAUDE_PROJECT_DIR = input.workspacePaths?.[0] || input.cwd || "";
    if (!process.env.CLAUDE_PROJECT_DIR) process.exit(0);
  }
  const dir = (antigravity ? process.env.CLAUDE_PROJECT_DIR : input.cwd) || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const root = fs.existsSync(dir) ? projectRoot(dir) : dir;
  const config = readConfig(root);
  if (!/^(off|0|false)$/i.test(process.env.BIEBER_FORGE ?? "")) {
    const rules = config.rules !== false
      ? fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "rules.md"), "utf8").trim()
      : "";
    let digest = "";
    if (config.handoff !== false) {
      try { digest = handoffDigest(root, input, config, Boolean(rules)); } catch { /* continue without digest */ }
      try {
        const lead = digest ? "\n" : rules ? "\n---\n" : "";
        const room = MAX_HANDOFF_BYTES - Buffer.byteLength(digest + lead, "utf8");
        const open = room > 200 ? openWork(root, { max: room }) : "";
        if (open) digest += lead + open;
      } catch { /* continue without the list of open work */ }
    }
    const additionalContext = rules + digest;
    if (additionalContext.trim()) {
      process.stdout.write(JSON.stringify(antigravity
        ? { injectSteps: [{ systemMessage: { systemMessage: additionalContext } }] }
        : { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } }));
    }
  }
} catch { /* the session goes on without the rules */ }
