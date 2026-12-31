// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Reads the trace of one eval run (one JSON event per line) and says what the agent used:
// the skills it started, the files of the plugin it read, and how often it ran a shell command.
// A score alone cannot tell a skill that gave poor advice from a skill that never started.
import fs from "node:fs";
import path from "node:path";

/** Tool calls in the order they were made, from the assistant events of the trace. */
export function toolCalls(text) {
  const calls = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    const content = event?.type === "assistant" ? event.message?.content : null;
    for (const part of Array.isArray(content) ? content : []) if (part?.type === "tool_use") calls.push({ name: part.name, input: part.input ?? {} });
  }
  return calls;
}

/** One name for a file that has several: the temp folder is a short name on Windows and a link on macOS. */
function real(file) {
  try { return fs.realpathSync.native(file); } catch { return path.resolve(file); }
}

/** What one run used. `pluginDir` is where the plugin was loaded from, so its own files can be told apart. */
export function usage(text, pluginDir) {
  const root = pluginDir ? real(pluginDir) : null;
  const calls = toolCalls(text);
  const skills = calls.filter((c) => c.name === "Skill").map((c) => String(c.input.skill ?? c.input.command ?? "")).filter(Boolean);
  const reads = root ? calls.filter((c) => c.name === "Read" && typeof c.input.file_path === "string")
    .map((c) => real(c.input.file_path)).filter((f) => f.startsWith(root + path.sep)).map((f) => path.relative(root, f).split(path.sep).join("/")) : [];
  return { skills: [...new Set(skills)], reads: [...new Set(reads)], shell: calls.filter((c) => c.name === "Bash").length };
}

/** The same for a trace file. A missing or unreadable trace gives null, never a guess. */
export function usageOf(file, pluginDir) {
  try { return usage(fs.readFileSync(file, "utf8"), pluginDir); } catch { return null; }
}

/** True if one of the skills belongs to the plugin: its name with or without the plugin's prefix. */
export const ownSkill = (skills, plugin, names) => skills.some((s) => s.startsWith(`${plugin}:`) || names.includes(s.replace(/^[\w-]+:/, "")));
