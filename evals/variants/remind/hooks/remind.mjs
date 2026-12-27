// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Benchmark variant, not part of the plugin: tells every session to start the skill work before changing code.
const additionalContext = "Before you change code, use the skill bieber-forge:work. Not for questions or an edit whose exact result the user gave, such as a typo.";
process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } }));
