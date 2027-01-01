// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// What a project needs beyond code: documents that stay true, a level it is measured by, wishes that change, a handover.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { audit } from "../scripts/audit.mjs";
import { baseline } from "../scripts/baseline.mjs";
import { handover } from "../scripts/handover.mjs";
import { listFiles } from "../scripts/lib.mjs";
import { deadCommands } from "../scripts/stale.mjs";
import { missedChanges, parseWork } from "../templates/hooks/forge-work.mjs";
import { apply, commit, project, put, run, script } from "./helpers.mjs";

const codes = (dir) => audit(dir).findings.map((f) => f.code);
const dead = (dir, body) => deadCommands(dir, body, listFiles(dir)).map((c) => c.command);
const point = (dir, id) => baseline(dir).find((p) => p.id === id);

test("stale: a command that cannot work any more is found, and what may work is left alone", () => {
  const dir = project({
    "package.json": '{"scripts":{"test":"x","build:web":"x"}}', "web/package.json": '{"scripts":{"dev":"x"}}', "scripts/seed.mjs": "1",
    Makefile: "VERSION := 1\nlint test: deps\n\tx\ndeps:\n\tx\n", ".gitignore": "dist/\n", "tools/a.py": "1",
  });
  assert.deepEqual(dead(dir, "Run `npm run e2e` or `npm run build:web`, `cd web && pnpm run dev`, `npm run test -- --watch`."), ["npm run e2e"]);
  assert.deepEqual(dead(dir, "```sh\n$ make lint VERSION=2\nmake ship   # all\nnode scripts/seed.mjs --all\nnode scripts/gone.mjs\nnode dist/app.js\npython tools/b.py\n```"), ["make ship   # all", "node scripts/gone.mjs", "python tools/b.py"]);
  assert.deepEqual(dead(dir, "`npm run <name>`, `node other-repo/x.mjs`, `--ask \"Bash(npm run deploy *)\"`, `make -C sub all`, `make`\n<!-- `npm run gone` -->\n```json\nnpm run gone\n```"), []);
  const computed = project({ Makefile: "include common.mk\nall:\n\tx\n" });
  assert.deepEqual(dead(computed, "`make anything`"), [], "targets may come from the included file");
  assert.deepEqual(dead(project({ "a.rs": "1" }), "`npm run x` and `make y`"), [], "no manifest to compare with");
});

test("audit: dead commands and links, an error in the instructions and one warning for all other documents", () => {
  const dir = project({
    "AGENTS.md": "See [a](docs/a.md). `npm run gone`\n", "package.json": '{"scripts":{"test":"x"}}', "a.js": "1",
    "docs/a.md": "[b](b.md) [site](/guides/x/) [mail](mailto:a@b.c) [gone](gone.md) [mine](file:///c:/me/x.md)", "docs/b.md": "[gone](../lost/x.md)", "docs/archive/old.md": "[gone](never.md)",
    "public/vendor/lib/README.md": "[x](nowhere.md) `npm run nothing`",
  });
  const found = audit(dir).findings.filter((f) => /^(dead-command|doc-dead-link)$/.test(f.code));
  assert.deepEqual(found.map((f) => [f.level, f.code, f.file]), [["error", "dead-command", "AGENTS.md"], ["warn", "doc-dead-link", "docs/a.md"]]);
  assert.match(found[1].message, /^3 links in 2 document\(s\) lead nowhere, in 1 of them to the disk of one person/);
});

test("baseline: settings without a default have to be named somewhere, and no value is ever shown", () => {
  const dir = project({
    "README.md": "# x\n```\nnpm start\n```\n", "src/a.js": "const a = process.env.API_KEY; const b = process.env.PORT || 3000; const c = process.env.STRIPE_SECRET; process.env.NODE_ENV",
    "src/b.py": 'x = os.environ["DB_URL"]\ny = os.getenv("REGION", "eu")\n', "tests/a.test.js": "process.env.ONLY_TEST", "node_modules_copy/x.js": "process.env.COPIED",
    ".env.example": "API_KEY=sk-canary-value\n",
  });
  const p = point(dir, "env-example");
  assert.equal(p.met, false);
  assert.match(p.seen, /^2 of 5 settings .*: STRIPE_SECRET, DB_URL$/);
  put(dir, { ".env.example": "API_KEY=sk-canary-value\n# STRIPE_SECRET=\nDB_URL=\n" });
  assert.equal(point(dir, "env-example").met, true);
  assert.doesNotMatch(JSON.stringify([baseline(dir), handover(dir)]), /canary/);
});

test("baseline: what a script cannot know is left to a person, and a plan is no proof", () => {
  const dir = project({ "README.md": "x", "a.js": "1", "docs/plans/ops.md": "# Plan\n## Backup\n- [ ] Task\n## Rollback\n", ".github/workflows/ci.yml": "on: push\njobs:\n  a:\n    steps:\n      - run: npm test\n" });
  assert.deepEqual(["readme", "backup", "rollback", "ci", "lint", "changelog"].map((id) => point(dir, id).met), [false, false, false, null, false, false]);
  put(dir, { "docs/run.md": "## Deploy\n## Logs\nTo roll back: start the old image.\n## Change log\n", "CHANGELOG.md": "x", ".claude/forge.json": '{"check":{"command":"npm test"}}' });
  commit(dir);
  assert.deepEqual(["deploy", "rollback", "logs", "backup", "ci", "changelog"].map((id) => point(dir, id).met), [null, null, null, false, true, true]);
});

test("baseline: the audit names what is missing for the agreed level, without what the owner declined", () => {
  const dir = project({ "AGENTS.md": "x", "a.js": "1" });
  assert.ok(!codes(dir).includes("baseline-missing"), "silent until somebody chose a level");
  apply(dir, "--mode", "shared", "--check", "node a.js", "--level", "product", "--decline", "changelog=the client keeps one");
  const gap = audit(dir).findings.find((f) => f.code === "baseline-missing");
  assert.match(gap.message, /readme .*tests .*lint .*ci /);
  assert.doesNotMatch(gap.message, /changelog|backup/);
  apply(dir, "--decline", "lint=one file");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, ".claude/forge.json"), "utf8")).baseline, { level: "product", declined: { changelog: "the client keeps one", lint: "one file" } });
  for (const bad of [["--level", "huge"], ["--decline", "lint"]]) assert.equal(run(dir, script("apply.mjs"), ["--dir", dir, ...bad]).code, 1);
  put(dir, { ".claude/forge.json": '{"baseline":{"level":"big"}}' });
  assert.ok(codes(dir).includes("baseline-config-invalid"));
});

const brief = (rows) => `# Project brief\n\nStatus: confirmed 2027-01-01\n\n## Requirements\n| REQ-01 | a |\n\n## Changed\n\n| Date | Requirement | Before | Now | Who decided |\n| --- | --- | --- | --- | --- |\n${rows}\n## Data\n| 2027-01-09 | REQ-09 | not a change |\n`;
const work = (status, more = "") => `# Bill\n${status}\nRequirements: REQ-01, REQ-02\n\n## Acceptance checks\n- [ ] 1. a\n\n## Decisions\n${more}\n\n## Now\nbuild it\n`;

test("status: open work that was agreed before a wish changed is named until somebody compared it", () => {
  const dir = project({ "docs/project-brief.md": brief("| 2027-01-05 | REQ-01 | whole month | by day | owner |\n"), "docs/work/bill.md": work("Status: approved 2027-01-02") });
  apply(dir, "--mode", "shared", "--check", "none");
  const problems = () => run(dir, path.join(dir, ".claude/hooks/forge-status.mjs"), ["--json"]).json().problems.filter((p) => /agreed before/.test(p));
  assert.match(problems()[0], /^docs\/work\/bill\.md was agreed before REQ-01 changed on 2027-01-05\. Compare it with docs\/project-brief\.md/);
  put(dir, { "docs/work/bill.md": work("Status: approved 2027-01-02", "- by day, change of 2027-01-05") });
  assert.deepEqual(problems(), []);
  put(dir, { "docs/work/bill.md": work("Status: approved 2027-01-06") });
  assert.deepEqual(problems(), []);
});

test("status: same day, no date, other requirements", () => {
  const changes = [{ date: "2027-01-05", reqs: ["REQ-01"], file: "b" }];
  const missed = (text) => missedChanges(parseWork("w.md", text), changes).length;
  assert.equal(missed(work("Status: approved 2027-01-05")), 1, "nobody can tell which came first");
  assert.equal(missed(work("Status: in progress")), 1);
  assert.equal(missed("# x\nStatus: approved 2027-01-01\nRequirements: REQ-02\n"), 0);
});

test("handover: says what the repository knows, and what nobody proved", () => {
  const dir = project({
    "README.md": "x", "package.json": '{"scripts":{"start":"node a.js"}}', "a.js": "// TODO: handle refunds\nprocess.env.SMTP_HOST", "compose.yml": "services:\n  db:\n    image: postgres:17\n  web:\n    image: ${IMAGE}\n", Dockerfile: "FROM node",
    "docs/project-brief.md": "# b\nStatus: confirmed\n| REQ-01 | Send mail | must |\n## Known problems today\nMail is slow.\n## Unknowns\n", "docs/archive/mail.md": "# Mail\n\n> Done: works.\n- [x] a\n- [ ] b\n", "docs/work/refund.md": "# Refund\nStatus: approved 2027-01-01\n- [ ] x\n## Now\nwrite it\n",
  });
  const before = fs.readdirSync(dir).join();
  const h = handover(dir);
  assert.deepEqual(h.settings, [{ name: "SMTP_HOST", readIn: "a.js", hasDefault: false, inExample: false }]);
  assert.deepEqual([h.services, h.deployFiles, h.requirements, h.knownProblems], [["postgres:17"], ["Dockerfile", "compose.yml"], [{ id: "REQ-01", text: "Send mail" }], "Mail is slow."]);
  assert.deepEqual(h.accepted, [{ file: "docs/archive/mail.md", title: "Mail", result: "> Done: works.", checksSeen: 1, checksNotSeen: 1 }]);
  assert.equal(h.openWork[0].next, "write it");
  assert.deepEqual(h.marksInCode, { count: 1, first: [{ at: "a.js:1", says: "TODO handle refunds" }] });
  assert.ok(h.notMet.some((p) => p.id === "backup" && p.state === "missing"));
  assert.equal(fs.readdirSync(dir).join(), before);
  assert.equal(run(dir, script("handover.mjs"), [dir]).json().project.stacks[0], "node");
});
