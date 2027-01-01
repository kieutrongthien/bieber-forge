// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Moving documents: links stay right, nothing is lost or overwritten.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { audit } from "../scripts/audit.mjs";
import { docsMove } from "../scripts/docs-move.mjs";
import { commit, git, project, put, run, script } from "./helpers.mjs";

const read = (dir, f) => fs.readFileSync(path.join(dir, f), "utf8");

test("docs move: corrects the links to and from a moved document, and leaves code alone", () => {
  const dir = project({
    "AGENTS.md": "[plan](docs/plans/a.md#top) [root](/docs/plans/a.md) [b](<docs/plans/b c.md>) [e](docs/plans/b%20c.md \"B\") [web](https://x.y/docs/plans/a.md) [`a`](./docs/plans/a.md)\n`[x](docs/plans/a.md)` stays\n```md\n[x](docs/plans/a.md)\n```\n[ref]: docs/plans/a.md\n[all](docs/plans/)\n",
    "docs/plans/a.md": "# A\r\n[b](b%20c.md) [code](../../src/x.js) [lost](gone.md) [self](#top) [img](img/p(1).png)\r\n", "docs/plans/b c.md": "[a](a.md)", "docs/plans/img/p(1).png": "x",
    "src/x.js": "// see docs/plans/a.md\n",
  });
  commit(dir);
  const plan = docsMove(dir, ["docs/plans/a.md", "docs/plans/b c.md"], { dryRun: true });
  assert.equal(git(dir, "status", "--porcelain"), "", "a dry run changes nothing");
  const r = docsMove(dir, ["docs/plans/a.md", "./docs/plans/b c.md"]);
  const { stillNamed, ...rest } = r;
  assert.deepEqual({ ...rest, dryRun: true }, plan);
  assert.equal(read(dir, "AGENTS.md"), "[plan](docs/archive/a.md#top) [root](/docs/archive/a.md) [b](<docs/archive/b c.md>) [e](docs/archive/b%20c.md \"B\") [web](https://x.y/docs/plans/a.md) [`a`](./docs/archive/a.md)\n`[x](docs/plans/a.md)` stays\n```md\n[x](docs/plans/a.md)\n```\n[ref]: docs/archive/a.md\n[all](docs/plans/)\n");
  assert.equal(read(dir, "docs/archive/a.md"), "# A\r\n[b](b%20c.md) [code](../../src/x.js) [lost](gone.md) [self](#top) [img](../plans/img/p(1).png)\r\n");
  assert.equal(read(dir, "docs/archive/b c.md"), "[a](a.md)");
  assert.deepEqual(stillNamed.map((l) => l.split(":").slice(0, 2).join(":")), ["AGENTS.md:1", "AGENTS.md:2", "AGENTS.md:4", "src/x.js:1"]);
  assert.match(git(dir, "status", "--porcelain"), /^R {2}docs\/plans\/a\.md -> docs\/archive\/a\.md|^RM docs\/plans\/a\.md/m);
});

test("docs move: another depth, a folder that becomes empty, and a file that git does not know yet", () => {
  const dir = project({ "README.md": "[plans](todo)\n", "todo/x.md": "[r](../README.md) [y](y.md)", "todo/y.md": "y" });
  commit(dir); put(dir, { "todo/new.md": "[x](x.md)" });
  const r = run(dir, script("docs-move.mjs"), ["--to", "docs/work/sub", "todo/x.md", "todo/y.md=docs/archive/2026-y.md", "todo/new.md"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(read(dir, "docs/work/sub/x.md"), "[r](../../../README.md) [y](../../archive/2026-y.md)");
  assert.equal(read(dir, "docs/work/sub/new.md"), "[x](x.md)");
  assert.deepEqual(JSON.parse(r.out).linksToEmptiedFolders, [{ file: "README.md", link: "todo" }]);
});

test("docs move: if one file cannot move, none does", () => {
  const dir = project({ "docs/plans/a.md": "plan", "docs/specs/a.md": "spec", "docs/archive/b.md": "old", "b.md": "new", "src/x.js": "1" });
  commit(dir);
  const refused = (args, why) => { assert.throws(() => docsMove(dir, args), why); assert.equal(git(dir, "status", "--porcelain"), ""); };
  refused(["docs/plans/a.md", "docs/specs/a.md"], /nothing was moved[\s\S]*docs\/specs\/a\.md: docs\/archive\/a\.md is taken/);
  refused(["docs/plans/a.md", "b.md"], /docs\/archive\/b\.md is taken/);
  refused(["docs/plans/a.md", "gone.md"], /gone\.md: no such document/);
  refused(["src/x.js"], /only \.md/);
  refused(["b.md=../b.md"], /outside the project/);
  assert.match(run(project({ "a.md": "x" }, { repo: false }), script("docs-move.mjs"), ["a.md"]).err, /not a git repository/);
});

test("the short path of init leaves a project that counts as set up, without a brief", () => {
  const dir = project({ "package.json": "{\"scripts\":{\"test\":\"node --test\"}}", "src/a.js": "1", "AGENTS.md": "# Shop\n\n[open work](docs/work/b.md)\n", "CLAUDE.md": "@AGENTS.md\n", "docs/plans/a.md": "Status: done\n", "specs/b.md": "# B\n- [x] one\n- [ ] two\n\n## Now\n\nDo two.\n" });
  commit(dir);
  assert.equal(audit(dir).mode, null);
  docsMove(dir, ["docs/plans/a.md"]); docsMove(dir, ["specs/b.md"], { to: "docs/work" });
  assert.equal(run(dir, script("apply.mjs"), ["--dir", ".", "--mode", "shared", "--check", "node --test"]).code, 0);
  const a = audit(dir);
  assert.deepEqual([a.mode, a.brief, a.check, a.errors], ["shared", null, "node --test", 0]);
  assert.deepEqual(a.findings.filter((f) => /^(plan|doc)-/.test(f.code)), []);
});
