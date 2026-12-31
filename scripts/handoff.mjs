// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Writes .claude/HANDOFF.md from a draft, for projects that may not have the hooks yet. The hook file does the work.
//
//   node handoff.mjs --from <draft.md> [--dir <project>]
if (!process.argv.includes("--from")) process.argv.push("--from");
await import("../templates/hooks/forge-handoff.mjs");
