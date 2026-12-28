// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { audit } from "../scripts/audit.mjs";
import { apply, project, put, run } from "./helpers.mjs";

const runArch = (dir, args = [], env = {}) =>
  run(dir, path.join(dir, ".claude/hooks/forge-arch.mjs"), args, { env });

test("forge-arch enforces JS/TS layer boundaries, allow exceptions, and ignores comments/strings", () => {
  const dir = project({
    "src/domain/order.ts": [
      "// import { db } from '../infra/db.ts';",
      'const note = "import from ../infra/db";',
      'import { saveOrder } from "../infra/db";',
      "export const create = () => saveOrder();\n",
    ].join("\n"),
    "src/domain/safe.ts": [
      "// import { db } from '../infra/db.ts';",
      'import { clock } from "../infra/clock";',
      "export const now = () => clock();\n",
    ].join("\n"),
    "src/infra/db.ts": "export const saveOrder = () => true;\n",
    "src/infra/clock.ts": "export const clock = () => 1;\n",
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0");
  put(dir, {
    ".claude/forge.json": JSON.stringify({
      version: 1,
      mode: "shared",
      check: { command: "node -e 0" },
      arch: {
        layers: [
          { from: "src/domain/**", forbid: ["src/infra/**"], allow: ["src/infra/clock.ts"] },
        ],
      },
    }),
  });

  const res = runArch(dir, ["--json"]);
  assert.equal(res.code, 2, res.err);
  const data = res.json();
  assert.equal(data.status, "fail");
  assert.equal(data.violations.length, 1, `expected only order.ts -> db.ts violation, got ${JSON.stringify(data.violations)}`);
  assert.equal(data.violations[0].rule, "layer-violation");
  assert.equal(data.violations[0].file, "src/domain/order.ts");
  assert.equal(data.violations[0].target, "src/infra/db.ts");

  // Fix violation -> passes cleanly.
  put(dir, { "src/domain/order.ts": "export const create = () => true;\n" });
  const clean = runArch(dir, ["--json"]);
  assert.equal(clean.code, 0, clean.err);
  assert.equal(clean.json().status, "pass");
});

test("forge-arch detects circular dependencies (noCycles) and maxFileLines with ignore globs", () => {
  const dir = project({
    "src/a.js": 'import { b } from "./b.js";\nexport const a = () => b();\n',
    "src/b.js": 'import { a } from "./a.js";\nexport const b = () => a();\n',
    "src/god.js": "export const x = 1;\n".repeat(45),
    "tests/fixture.js": "export const y = 1;\n".repeat(60),
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0");
  put(dir, {
    ".claude/forge.json": JSON.stringify({
      version: 1,
      mode: "shared",
      check: { command: "node -e 0" },
      arch: {
        noCycles: true,
        maxFileLines: 40,
        ignore: ["tests/**"],
      },
    }),
  });

  const res = runArch(dir, ["--json"]);
  assert.equal(res.code, 2);
  const data = res.json();
  assert.ok(data.violations.some((v) => v.rule === "circular-dependency"), "must detect a.js <-> b.js cycle");
  assert.ok(data.violations.some((v) => v.rule === "file-too-long" && v.file === "src/god.js"), "must flag src/god.js");
  assert.ok(!data.violations.some((v) => v.file === "tests/fixture.js"), "ignored tests/fixture.js must not be flagged");
});

test("forge-arch checks Python and Go layer imports across Windows/POSIX paths", () => {
  const dir = project({
    "src/domain/user.py": "from src.infra.repo import save_user\n# from src.ui.view import render\n",
    "src/infra/repo.py": "def save_user(): return True\n",
    "internal/domain/order.go": 'package domain\nimport (\n  "example.com/app/internal/infra"\n)\n',
    "internal/infra/store.go": "package infra\n",
  });
  apply(dir, "--mode", "shared", "--check", "node -e 0");
  put(dir, {
    ".claude/forge.json": JSON.stringify({
      version: 1,
      mode: "shared",
      check: { command: "node -e 0" },
      arch: {
        layers: [
          { from: "src/domain/**", forbid: ["src/infra/**", "src/ui/**"] },
          { from: "internal/domain/**", forbid: ["internal/infra/**"] },
        ],
      },
    }),
  });

  const res = runArch(dir, ["--json"]);
  assert.equal(res.code, 2);
  const files = res.json().violations.map((v) => v.file).sort();
  assert.deepEqual(files, ["internal/domain/order.go", "src/domain/user.py"]);
});

test("forge-arch returns empty (exit 0) when unconfigured, exit 1 on bad config, and audit flags arch-config-invalid", () => {
  const dir = project({ "src/a.js": "export const a = 1;\n", "AGENTS.md": "# App\n", "CLAUDE.md": "@AGENTS.md\n" });
  apply(dir, "--mode", "shared", "--check", "node -e 0");
  const empty = runArch(dir, ["--json"]);
  assert.equal(empty.code, 0, empty.err);
  assert.equal(empty.json().status, "empty");

  put(dir, {
    ".claude/forge.json": JSON.stringify({
      version: 1,
      mode: "shared",
      check: { command: "node -e 0" },
      arch: { maxFileLines: -5, layers: [{ from: "src/**" }] },
    }),
  });
  assert.equal(runArch(dir, ["--json"]).code, 1);
  const findings = audit(dir).findings.filter((f) => f.code === "arch-config-invalid");
  assert.ok(findings.length >= 1, "audit must report arch-config-invalid");
});
