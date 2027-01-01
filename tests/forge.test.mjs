// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ROOT, apply, commit, git, project, put, run, script, session, temp } from "./helpers.mjs";

const FAILS_ON_BAD = "node -e \"process.exit(require('fs').existsSync('BAD') ? 1 : 0)\"";
const read = (dir, f) => fs.readFileSync(path.join(dir, f), "utf8");
const json = (dir, f) => JSON.parse(read(dir, f));
const status = (dir) => git(dir, "status", "--porcelain", "-uall");
const audit = (dir) => run(ROOT, script("audit.mjs"), [dir]).json();
const codes = (dir, level) => audit(dir).findings.filter((f) => !level || f.level === level).map((f) => f.code);
const scan = (dir) => run(ROOT, script("scan.mjs"), [dir]);
const commands = (dir) => scan(dir).json().commands.local.map((c) => c.run);

/* ---- apply ---- */

test("apply merges, keeps what was there, and changes nothing the second time", () => {
  const dir = project({ ".claude/settings.json": JSON.stringify({ model: "opus", permissions: { deny: ["Read(x)"] }, hooks: { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] } }, null, 4) });
  const args = ["--mode", "shared", "--check", "true", "--format", "ts,js=prettier --write {file}", "--ask", "Edit(./src/payments/**)", "--protect-branch", "main", "--no-attribution"];
  apply(dir, ...args);
  const first = read(dir, ".claude/settings.json");
  assert.ok(apply(dir, ...args).files.every((f) => f.change === "same"));
  assert.equal(read(dir, ".claude/settings.json"), first);
  assert.match(first, /^ {4}"model"/m, "the indentation is kept");
  const s = JSON.parse(first);
  assert.equal(s.model, "opus"); assert.equal(s.hooks.Stop.length, 2); assert.equal(s.attribution.commit, "");
  for (const r of ["Read(x)", "Bash(git push * --force)", "PowerShell(git push --force *)", "Bash(git push * --force *)"]) assert.ok(s.permissions.deny.includes(r), r);
  for (const r of ["Bash(git push * main)", "Bash(git push * *:main)"]) assert.ok(s.permissions.ask.includes(r) && !s.permissions.deny.includes(r), `${r}: a person may want it`);
  assert.ok(s.permissions.ask.includes("Edit(./src/payments/**)"));
});

test("apply keeps line ends, and options that are not passed again", () => {
  const dir = project({ ".claude/settings.json": '{\r\n\t"model": "opus"\r\n}\r\n' });
  apply(dir, "--mode", "shared", "--check", "a", "--check-timeout", "90", "--check-ignore", "*.md", "--format", "ts,vue=prettier --write {file}");
  assert.ok(!/[^\r]\n/.test(read(dir, ".claude/settings.json"))); assert.match(read(dir, ".claude/settings.json"), /\r\n\t"model"/);
  apply(dir, "--check", "b", "--check-windows", "b.cmd", "--format", "ts=biome format --write {file}");
  const f = json(dir, ".claude/forge.json");
  assert.deepEqual(f.check, { timeoutSeconds: 90, command: "b", ignore: ["*.md"], windows: "b.cmd" });
  assert.deepEqual(f.format, [{ ext: ["vue"], command: "prettier --write {file}" }, { ext: ["ts"], command: "biome format --write {file}" }]);
});

test("apply: dry run writes nothing, broken settings are left alone, the first run needs a mode", () => {
  const dir = project({ "a.js": "" });
  apply(dir, "--mode", "personal", "--check", "true", "--dry-run");
  assert.ok(!fs.existsSync(path.join(dir, ".claude"))); assert.doesNotMatch(read(dir, ".git/info/exclude"), /bieber/);
  assert.equal(run(dir, script("apply.mjs"), ["--dir", dir, "--check", "x"]).code, 1);
  put(dir, { ".claude/settings.json": "{ broken" });
  assert.equal(run(dir, script("apply.mjs"), ["--dir", dir, "--mode", "shared"]).code, 1);
  assert.equal(read(dir, ".claude/settings.json"), "{ broken");
});

test("a personal setup never shows in git, from the first step on", () => {
  const repo = project({ "app [x]/a.js": "", "b.js": "" });
  for (const dir of [repo, path.join(repo, "app [x]")]) {
    apply(dir, "--mode", "personal", "--prepare");
    put(dir, { ".claude/project-brief.md": "x" }); assert.equal(status(repo), "");
    apply(dir, "--check", "true", "--format", "js=x {file}");
    put(dir, { "CLAUDE.local.md": "x", ".claude/skills/release/SKILL.md": "x", ".claude/rules/pay.md": "x" });
    assert.equal(status(repo), "");
  }
});

test("personal mode in a repository whose team uses the plugin changes no team file and follows it", () => {
  const dir = project({ "a.js": "" }); apply(dir, "--mode", "shared", "--check", "team"); commit(dir);
  apply(dir, "--mode", "personal", "--ask", "Bash(deploy *)");
  assert.equal(status(dir), "");
  assert.equal(json(dir, ".claude/settings.local.json").hooks, undefined, "the hook would run twice");
  assert.equal(json(dir, ".claude/forge.local.json").check, undefined, "the team's check stays in charge");
});

test("going from personal to shared reaches teammates completely", () => {
  const dir = project({ "a.js": "" }); apply(dir, "--mode", "personal", "--check", FAILS_ON_BAD);
  assert.deepEqual(apply(dir, "--mode", "shared").warnings.filter((w) => /git ignores/.test(w)), []);
  assert.equal(json(dir, ".claude/settings.local.json").hooks, undefined);
  put(dir, { ".gitignore": ".claude/settings.local.json\n" }); commit(dir);
  const clone = path.join(temp("c"), "clone"); git(dir, "clone", "-q", dir, clone);
  const p = session(clone); p.start(); p.bad(); assert.equal(p.stop().code, 2);
  assert.deepEqual(codes(clone).filter((c) => /hook/.test(c)), []);
});

test("shared files that git ignores are reported by apply and audit", () => {
  const dir = project({ ".gitignore": ".claude/*\n!.claude/settings.json\n", "a.js": "" });
  assert.match(apply(dir, "--mode", "shared", "--check", "true").warnings.join(), /git ignores .*forge-check\.mjs/);
  assert.ok(codes(dir, "error").includes("hook-not-shared"));
});

test("apply without the guard denies reading env files that git does not track, wherever they are", () => {
  const dir = project({ ".gitignore": ".env*\n" });
  put(dir, { ".env.staging": "A=1", "services/java/app/.env.uat": "A=1", ".env.example": "A=" });
  const deny = apply(dir, "--mode", "shared", "--guard", "off").settings.permissions.deny;
  assert.ok(deny.includes("Read(**/.env)")); assert.ok(deny.includes("Read(./.env.staging)")); assert.ok(deny.includes("Read(./services/java/app/.env.uat)")); assert.ok(!deny.some((d) => /example/.test(d)));
  assert.ok(!codes(dir).includes("secret-readable"));
});

test("apply excludes .claude/HANDOFF.md in shared mode so updating it never dirties git or re-runs checks", () => {
  const repo = project({ "app [x]/a.js": "1\n" });
  const dir = path.join(repo, "app [x]");
  apply(dir, "--mode", "shared", "--check", FAILS_ON_BAD);
  commit(repo);
  const s = session(dir);
  s.start();
  assert.equal(s.stop().code, 0);
  const runsBefore = s.runs();
  put(dir, { ".claude/HANDOFF.md": "State: active\nSlice: S1.1\n" });
  assert.equal(status(repo), "");
  assert.equal(s.stop().code, 0);
  assert.equal(s.runs(), runsBefore);
  const settings = json(dir, ".claude/settings.json");
  const preCompact = settings.hooks?.PreCompact?.flatMap((g) => g.hooks ?? []) ?? [];
  assert.ok(preCompact.some((h) => /forge-handoff\.mjs$/.test(h.args?.[0] ?? "") && h.args.includes("--precompact")));
});

test("apply in personal mode excludes untracked AGENTS.override.md but leaves a tracked team AGENTS.override.md alone", () => {
  const untracked = project({ "a.js": "" });
  apply(untracked, "--mode", "personal", "--prepare");
  put(untracked, { "AGENTS.override.md": "local\n", ".claude/HANDOFF.md": "State: active\n" });
  assert.equal(status(untracked), "");

  const tracked = project({ "a.js": "", "AGENTS.override.md": "team\n" });
  apply(tracked, "--mode", "personal", "--prepare");
  assert.doesNotMatch(read(tracked, ".git/info/exclude"), /AGENTS\.override\.md/);
});

test("apply copies forge-handoff.mjs and respects --handoff off", () => {
  const dir = project({ "a.js": "" });
  apply(dir, "--mode", "shared", "--check", "true", "--handoff", "off");
  assert.equal(json(dir, ".claude/forge.json").handoff, false);
  assert.equal(json(dir, ".claude/settings.json").hooks?.PreCompact, undefined);
  assert.ok(fs.existsSync(path.join(dir, ".claude/hooks/forge-handoff.mjs")));
});

test("apply handles CRLF .git/info/exclude idempotently, warns when shared .gitignore omits .claude/HANDOFF.md, and lets personal --handoff on override team off", () => {
  const dir = project({ "a.js": "" });
  const excludeFile = path.join(dir, ".git/info/exclude");
  fs.writeFileSync(excludeFile, "*.tmp\r\n");
  const r1 = apply(dir, "--mode", "shared", "--check", "true", "--handoff", "off");
  assert.ok(r1.warnings.some((w) => /\.claude\/HANDOFF\.md/.test(w) && /\.gitignore/.test(w)), "should advise adding .claude/HANDOFF.md to .gitignore for clones");
  put(dir, { ".gitignore": ".claude/HANDOFF.md\n" });
  const r2 = apply(dir, "--mode", "shared", "--check", "true", "--handoff", "off");
  assert.ok(!r2.warnings.some((w) => /\.claude\/HANDOFF\.md/.test(w)));
  // Convert exclude to CRLF and re-run: must NOT duplicate our block.
  fs.writeFileSync(excludeFile, fs.readFileSync(excludeFile, "utf8").replace(/\r?\n/g, "\r\n"));
  apply(dir, "--mode", "shared", "--check", "true", "--handoff", "off");
  assert.equal((fs.readFileSync(excludeFile, "utf8").match(/# bieber-forge:/g) ?? []).length, 2);

  // Personal --handoff on must override team forge.json handoff:false.
  commit(dir);
  apply(dir, "--mode", "personal", "--handoff", "on");
  assert.equal(json(dir, ".claude/forge.local.json").handoff, true);

  // Negated !.claude/HANDOFF.md in .gitignore must STILL warn; non-ASCII subfolder .gitignore must NOT false-warn.
  const neg = project({ "a.js": "", ".gitignore": ".claude/*\n!.claude/HANDOFF.md\n" });
  const rNeg = apply(neg, "--mode", "shared", "--check", "true");
  assert.ok(rNeg.warnings.some((w) => /\.claude\/HANDOFF\.md/.test(w)), "negated !.claude/HANDOFF.md must warn");

  const uni = project({ "thử app/a.js": "", "thử app/.gitignore": ".claude/HANDOFF.md\n" });
  const rUni = apply(path.join(uni, "thử app"), "--mode", "shared", "--check", "true");
  assert.ok(!rUni.warnings.some((w) => /\.claude\/HANDOFF\.md/.test(w)), "non-ASCII subfolder .gitignore must not false-warn");
});

/* ---- scan ---- */

test("scan: empty folder, and a remote with a password", () => {
  const s = scan(project({}, { repo: false })).json();
  assert.equal(s.kind, "new"); assert.equal(s.git.isRepo, false);
  const dir = project({ ".env": "TOKEN=hunter2" }); git(dir, "remote", "add", "origin", "https://user:secret@example.com/a.git");
  assert.doesNotMatch(scan(dir).out, /hunter2|secret@/);
});

test("scan: pnpm monorepo, a broken manifest does not stop it", () => {
  const dir = project({ "package.json": JSON.stringify({ scripts: { check: "turbo check" } }), "pnpm-lock.yaml": "", "apps/web/package.json": JSON.stringify({ scripts: { dev: "vite" }, dependencies: { vue: "3" }, devDependencies: { typescript: "5" } }), "apps/api/package.json": "<<<<<<< HEAD", "apps/web/a.ts": "" });
  const s = scan(dir).json();
  assert.deepEqual(s.brokenManifests, ["apps/api/package.json"]); assert.ok(["typescript", "vue", "web"].every((x) => s.stacks.includes(x)));
  assert.deepEqual(s.commands.local.map((c) => c.run), ["pnpm run check", "cd apps/web && pnpm run dev"]);
});

test("scan: Laravel, Maven modules, Rust, Godot, separate backend and frontend", () => {
  assert.ok(commands(project({ "composer.json": "{}", artisan: "", "app/a.php": "" })).includes("php artisan test"));
  assert.deepEqual(commands(project({ "pom.xml": "", "shop-api/pom.xml": "", "shop-api/A.java": "" })), ["mvn test"]);
  assert.deepEqual(commands(project({ "backend/pom.xml": "", "backend/mvnw": "", "frontend/package.json": '{"scripts":{"build":"x"}}', "frontend/yarn.lock": "", "backend/A.java": "" })), ["cd backend && ./mvnw test", "cd frontend && yarn run build"]);
  assert.deepEqual(commands(project({ "Cargo.toml": "", "crates/a/Cargo.toml": "", "crates/a/src/lib.rs": "" })), ["cargo test --workspace"]);
  const godot = scan(project({ "project.godot": "", "main.tscn": "" })).json(); assert.equal(godot.kind, "existing"); assert.ok(godot.stacks.includes("godot"));
});

test("scan: a repository made of submodules is an existing project", () => {
  const lib = project({ "pom.xml": "", "src/A.java": "" }); const dir = project({ "README.md": "" });
  git(dir, "submodule", "add", "-q", lib, "service"); commit(dir);
  const s = scan(dir).json(); assert.equal(s.kind, "existing"); assert.ok(s.stacks.includes("java"));
});

test("scan: reads GitHub, GitLab and Jenkins commands", () => {
  const dir = project({
    ".github/workflows/ci.yml": "jobs:\n  a:\n    steps:\n      - run: npm ci\n      - name: x\n        run: |\n          npm test\n          npm run build\n      - uses: y\n",
    ".gitlab-ci.yml": "test:\n  stage: t\n  script:\n    - mvn verify\n    - echo done\n  only: [main]\n",
    Jenkinsfile: "steps { sh 'npm run lint'\n sh '''\n docker build .\n''' }",
  });
  assert.deepEqual(scan(dir).json().commands.ci.map((c) => c.run).sort(), ["docker build .", "echo done", "mvn verify", "npm ci", "npm run build", "npm run lint", "npm test"]);
});

test("scan: risk folders also from class names", () => {
  const s = scan(project({ "app/Http/Controllers/PaymentController.php": "", "src/main/java/x/RefundService.java": "", "src/border.ts": "", "src/authors/list.ts": "", "database/migrations/1.php": "" })).json();
  const folders = s.riskFolders.map((r) => r.folder);
  for (const f of ["app/Http/Controllers", "src/main/java/x", "database/migrations"]) assert.ok(folders.includes(f), f);
  assert.ok(!folders.includes("src"));
});

/* ---- audit ---- */

test("audit: dead links and imports are errors, paths in code only when likely, and then warnings", () => {
  const dir = project({ ".gitignore": "dist/\n", "src/app/main.ts": "", "docs/a.md": "", "CLAUDE.md": "@AGENTS.md\n",
    "AGENTS.md": "[ok](docs/a.md) [web](https://x.y/z.md) `app/main.ts` `src/**/*.ts` `dist/out.js` `owner/repo` `api/users.json` `com/acme/Foo.java` `docs/NNN-x.md` {{ $t(\"key\") }} ${{ secrets.X }}\n`.agents/workflows/build.md` `docs/specs/login.md` [gone](docs/gone.md)\n```\n[x](fake.md)\n```\n" });
  const dead = audit(dir).findings.filter((f) => f.code === "dead-reference").map((f) => `${f.level} ${f.message.match(/"(.+)"/)[1]}`).sort();
  assert.deepEqual(dead, ["error docs/gone.md", "warn .agents/workflows/build.md", "warn docs/specs/login.md"]);
  assert.ok(!codes(dir).includes("placeholder"));
});

test("audit: AGENTS.md that Claude Code does not load", () => {
  const hidden = (files) => codes(project(files)).includes("agents-md-ignored");
  assert.ok(hidden({ "AGENTS.md": "x", "CLAUDE.md": "See AGENTS.md" }));
  assert.ok(hidden({ "AGENTS.md": "x", "CLAUDE.local.md": "mine" }));
  assert.ok(hidden({ "AGENTS.md": "x", ".claude/CLAUDE.md": "@AGENTS.md" }), "the import starts from .claude/");
  assert.ok(!hidden({ "AGENTS.md": "x", ".claude/CLAUDE.md": "@../AGENTS.md" }));
  assert.ok(!hidden({ "AGENTS.md": "x", "CLAUDE.md": "@AGENTS.md\n" }));
  assert.ok(!hidden({ "AGENTS.md": "x" }));
  const parent = project({ "CLAUDE.md": "x", "sub/AGENTS.md": "x" });
  assert.ok(codes(path.join(parent, "sub")).includes("agents-md-ignored"));
});

test("audit: size, skills outside .claude, open brief, placeholders, bad json", () => {
  const c = codes(project({ "AGENTS.md": "x".repeat(33000), ".agents/skills/s/SKILL.md": "---\ndescription: d\n---", "docs/project-brief.md": "[OPEN] q [FILL: x]", ".claude/settings.json": "{,}", ".claude/skills/z/SKILL.md": "no front matter" }), "error");
  for (const x of ["too-big-for-codex", "skills-not-loaded", "brief-open", "placeholder", "bad-json", "skill-no-description"]) assert.ok(c.includes(x), x);
});

test("audit: a tracked .env is an error, one that frameworks commit is not", () => {
  const a = audit(project({ "deep/er/and/deeper/.env": "DB_PASSWORD=hunter2" })).findings.find((f) => f.code === "secret-tracked");
  assert.equal(a.level, "error");
  assert.ok(!codes(project({ ".env.development": "VITE_API_URL=https://x", ".env.testing": "DB_PASSWORD=" })).includes("secret-tracked"));
  const b = run(ROOT, script("audit.mjs"), [project({ ".env.production": "API_KEY=abc123" })]);
  const f = b.json().findings.find((x) => x.code === "secret-tracked");
  assert.equal(f.level, "warn"); assert.match(f.message, /API_KEY/); assert.doesNotMatch(b.out, /abc123/);
});

test("audit: a password in Spring configuration", () => {
  const r = run(ROOT, script("audit.mjs"), [project({ "src/main/resources/application-prod.yml": "spring:\n  datasource:\n    password: hunter2\n", "src/main/resources/application.yml": "    password: ${DB_PASSWORD}\n" })]);
  assert.deepEqual(r.json().findings.filter((f) => f.code === "secret-in-config").map((f) => f.file), ["src/main/resources/application-prod.yml"]);
  assert.doesNotMatch(r.out, /hunter2/);
});

test("audit: no git and no check are said", () => {
  const c = codes(project({ "a.js": "" }, { repo: false })); assert.ok(c.includes("no-git")); assert.ok(c.includes("no-check"));
  const dir = project(); apply(dir, "--mode", "shared"); assert.ok(!codes(dir).includes("no-check"), "the hook waits for the first code");
  put(dir, { "a.js": "" }); assert.ok(codes(dir).includes("no-check"));
});

test("audit: another process plugin is named, unless the project switched it off", () => {
  const home = temp("home"); put(home, { "settings.json": JSON.stringify({ enabledPlugins: { "superpowers@market": true, "figma@market": true, "caveman@caveman": false } }) });
  const found = (dir) => run(ROOT, script("audit.mjs"), [dir], { env: { CLAUDE_CONFIG_DIR: home } }).json().findings.filter((f) => f.code === "other-process-plugin").map((f) => f.file);
  assert.deepEqual(found(project({ "a.js": "" })), ["superpowers@market"]);
  assert.deepEqual(found(project({ ".claude/settings.json": JSON.stringify({ enabledPlugins: { "superpowers@market": false } }) })), []);
  assert.deepEqual(found(project({ ".claude/settings.json": '{"enabledPlugins":{"superpowers@market":false}}', ".claude/settings.local.json": '{"enabledPlugins":{"superpowers@market":true}}' })), ["superpowers@market"]);
});

test("audit: mentioning .claude/HANDOFF.md in AGENTS.md is never a dead-reference when absent", () => {
  const dir = project({ "a.js": "", "AGENTS.md": "Read `.claude/HANDOFF.md` first.\n", "CLAUDE.md": "@AGENTS.md\n" });
  assert.ok(!codes(dir).includes("dead-reference"));
});

test("audit: reports handoff-too-long and handoff-stale accurately", () => {
  const longBody = ["State: active", "Slice: S1.1", ...Array.from({ length: 105 }, (_, i) => `- line ${i}`)].join("\n");
  const dir = project({
    "a.js": "1\n",
    "AGENTS.md": "[roadmap](docs/roadmap.md)\n",
    "CLAUDE.md": "@AGENTS.md\n",
    "docs/roadmap.md": "| S1.1 | Core | REQ-01 | medium | done | demo |\n",
  });
  put(dir, { ".claude/HANDOFF.md": longBody });
  const c = codes(dir, "warn");
  assert.ok(c.includes("handoff-too-long"));
  assert.ok(c.includes("handoff-stale"));

  put(dir, { ".claude/HANDOFF.md": "State: idle\nSlice: none\n" });
  const cIdle = codes(dir, "warn");
  assert.ok(!cIdle.includes("handoff-stale"));
  assert.ok(!cIdle.includes("handoff-too-long"));
});

test("audit: reports roadmap-req-orphan and work-file-stale", () => {
  const dir = project({
    "a.js": "1\n",
    "AGENTS.md": "[brief](docs/project-brief.md) [roadmap](docs/roadmap.md)\n",
    "CLAUDE.md": "@AGENTS.md\n",
    "docs/project-brief.md": "Status: confirmed 2026-12-28\n<!-- Example: REQ-99 -->\n| REQ-01 | Login | must | ok |\n| REQ-02 | Billing | must | ok |\n",
    "docs/roadmap.md": "| S1.1 | Login | REQ-01 | medium | todo | demo |\n",
    "docs/work/s1-0.md": "# S1.0\nStatus: done\n",
  });
  const res = audit(dir);
  const orphan = res.findings.find((f) => f.code === "roadmap-req-orphan");
  assert.ok(orphan, "expected roadmap-req-orphan");
  assert.match(orphan.message, /REQ-02/);
  assert.doesNotMatch(orphan.message, /REQ-99/, "HTML comment REQ IDs must be ignored");
  assert.ok(res.findings.some((f) => f.code === "work-file-stale"));
});

test("audit: handoff-stale handles monorepo subfolder, Vietnamese filenames, and newer commits accurately", () => {
  const repo = project({ "app/a.js": "1\n", "app/AGENTS.md": "# App\n", "app/CLAUDE.md": "@AGENTS.md\n" });
  const sub = path.join(repo, "app");
  put(sub, { "thử.js": "2\n" });
  const past = new Date(Date.now() - 20_000);
  fs.utimesSync(path.join(sub, "thử.js"), past, past);
  put(sub, { ".claude/HANDOFF.md": "State: active\nSlice: S1.1\n" });
  // Newer HANDOFF.md than dirty file in subfolder + Vietnamese name must NOT be stale.
  assert.ok(!codes(sub, "warn").includes("handoff-stale"));

  // Committing newer work after HANDOFF.md MUST flag handoff-stale.
  const older = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(sub, ".claude/HANDOFF.md"), older, older);
  commit(repo);
  assert.ok(codes(sub, "warn").includes("handoff-stale"));
});

test("design approval gate: design initializes active handoff only after PO approval and contract requires approved roadmap", () => {
  const designSkill = fs.readFileSync(path.join(ROOT, "skills/design/SKILL.md"), "utf8");
  const idxApproval = designSkill.indexOf("## 6. PO approval gate");
  const idxActive = designSkill.indexOf("State: active");
  assert.ok(idxApproval > 0 && idxActive > idxApproval, "State: active handoff must only be initialized after PO approval gate");

  const contract = fs.readFileSync(path.join(ROOT, "skills/work/references/contract.md"), "utf8");
  assert.doesNotMatch(contract, /Status:\s*approved.*or.*\.claude\/HANDOFF\.md/i);
  assert.doesNotMatch(contract, /apply\.mjs/, "work/contract.md must not tell agents to run inaccessible apply.mjs");

  const agentsTpl = fs.readFileSync(path.join(ROOT, "templates/files/AGENTS.md"), "utf8");
  assert.match(agentsTpl, /autonomous|approved roadmap/i, "AGENTS.md must distinguish approved roadmap slices from ad-hoc large tasks");
});

test("audit: hardened factory checks (exact 100 lines, backticked/prefix Slice IDs, # Slice headings, roadmap HTML comments, strict paths, handoff-tracked, [FILL:] in factory docs)", () => {
  const exact100 = ["State: idle", ...Array.from({ length: 99 }, (_, i) => `- l${i}`)].join("\n") + "\n";
  const dir = project({
    "a.js": "1\n",
    "AGENTS.md": "<!-- roadmap.md -->\n[brief](docs/project-brief.md)\n",
    "CLAUDE.md": "@AGENTS.md\n",
    "docs/project-brief.md": "Status: confirmed 2026-12-28\n| REQ-01 | A | must | ok |\n| REQ-02 | B | must | ok |\n",
    "docs/roadmap.md": "<!-- REQ-02 -->\n| `S1.1` | Core | REQ-01 | large | `done` | demo |\n| S1.1-hotfix | Fix | REQ-01 | small | done | demo |\n",
    "docs/architecture.md": "# Arch\n[FILL: system]\n",
    "docs/work/login.md": "# Slice S1.1: Core\nStatus: approved 2026-12-28\n",
    ".claude/HANDOFF.md": exact100,
  });
  const res = audit(dir);
  const byCode = (c) => res.findings.filter((f) => f.code === c);
  assert.equal(byCode("handoff-too-long").length, 0, "exact 100 lines with trailing newline must NOT warn");
  assert.equal(byCode("handoff-tracked").length, 1, "tracked .claude/HANDOFF.md must be flagged");
  assert.equal(byCode("roadmap-req-orphan").length, 1, "commented REQ-02 in roadmap.md must NOT hide orphan");
  assert.equal(byCode("work-file-stale").length, 1, "# Slice S1.1: Core must match done S1.1");
  assert.ok(byCode("factory-doc-unlinked").some((f) => f.file === "docs/roadmap.md"), "HTML comment mention must NOT satisfy factory-doc-unlinked");
  assert.ok(byCode("placeholder").some((f) => f.file === "docs/architecture.md"), "[FILL:] in architecture.md must be caught");

  // Prefix-collision check: S1.1 (todo) must NOT match S1.1-hotfix (done).
  const prefixDir = project({
    "a.js": "1\n",
    "AGENTS.md": "[roadmap](docs/roadmap.md)\n",
    "CLAUDE.md": "@AGENTS.md\n",
    "docs/roadmap.md": "| S1.1 | Core | REQ-01 | large | todo | demo |\n| S1.1-hotfix | Fix | REQ-01 | small | done | demo |\n",
    "docs/work/s1-1.md": "# Slice S1.1: Core\nStatus: approved 2026-12-28\n",
  });
  assert.equal(audit(prefixDir).findings.filter((f) => f.code === "work-file-stale").length, 0, "S1.1-hotfix done must not mark S1.1 stale");
});

test("audit: reports mcp-bloat without leaking MCP secrets from .mcp.json", () => {
  const bloated = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    ".mcp.json": JSON.stringify({
      mcpServers: {
        filesystem: { command: "npx", env: { API_TOKEN: "super-secret-999" } },
        figma: { command: "npx" },
        sentry: { command: "npx" },
        linear: { command: "npx" },
        notion: { command: "npx" },
      },
    }),
  });
  const res = run(ROOT, script("audit.mjs"), [bloated]);
  const findings = res.json().findings.filter((f) => f.code === "mcp-bloat");
  assert.ok(findings.length >= 1, "expected mcp-bloat warning");
  assert.doesNotMatch(res.out, /super-secret-999/, "must never leak MCP env values");

  const lean = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    ".mcp.json": JSON.stringify({ mcpServers: { figma: { command: "npx" }, sentry: { command: "npx" } } }),
  });
  assert.ok(!codes(lean, "warn").includes("mcp-bloat"));
});

test("audit: reports cache-buster-in-instructions on volatile timestamps or status sections in AGENTS.md", () => {
  const volatile = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\nLast updated: 2026-12-28 14:30\n## Current Status\nWorking on auth.\n",
    "CLAUDE.md": "@AGENTS.md\n",
  });
  assert.ok(codes(volatile, "warn").includes("cache-buster-in-instructions"));

  const clean = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n```txt\nLast updated: 2026-12-28 14:30\n```\n",
    "CLAUDE.md": "@AGENTS.md\n",
  });
  assert.ok(!codes(clean, "warn").includes("cache-buster-in-instructions"));
});

test("audit: reports unscoped-rules-bloat when .claude/rules/*.md without paths: exceed 2,000 tokens", () => {
  const big = "rule line ".repeat(900);
  const unscoped = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    ".claude/rules/global.md": big,
  });
  assert.ok(codes(unscoped, "warn").includes("unscoped-rules-bloat"));

  const scoped = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    ".claude/rules/scoped.md": `---\npaths:\n  - "src/**"\n---\n${big}`,
  });
  assert.ok(!codes(scoped, "warn").includes("unscoped-rules-bloat"));
});

test("apply --holdout-dir .forge-holdouts configures repo holdout mode and adds Read/Edit/Write/shell deny rules", () => {
  const dir = project({ "a.js": "" });
  apply(dir, "--mode", "shared", "--check", "true", "--holdout-dir", ".forge-holdouts");
  assert.deepEqual(json(dir, ".claude/forge.json").holdout, { mode: "repo", dir: ".forge-holdouts" });
  const deny = json(dir, ".claude/settings.json").permissions.deny;
  for (const rule of [
    "Read(./.forge-holdouts/**)",
    "Edit(./.forge-holdouts/**)",
    "Write(./.forge-holdouts/**)",
    "Bash(* .forge-holdouts*)",
    "PowerShell(* .forge-holdouts*)",
  ]) assert.ok(deny.includes(rule), `missing deny rule ${rule}`);
  assert.ok(fs.existsSync(path.join(dir, ".claude/hooks/forge-holdout.mjs")));
});

test("audit flags holdout-unprotected when repo holdout folder lacks deny rules, and clears once apply protects it", () => {
  const dir = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    ".forge-holdouts/manifest.json": '{"version":1,"scenarios":[]}\n',
  });
  assert.ok(codes(dir, "error").includes("holdout-unprotected"));
  apply(dir, "--mode", "shared", "--check", "true", "--holdout-dir", ".forge-holdouts");
  assert.ok(!codes(dir, "error").includes("holdout-unprotected"));
});

test("v0.5 review regressions: hardened holdout deny rules, --holdout-dir traversal/root rejection, nested rules, inline-code cache-buster (C3, I11, I12)", () => {
  // I11: Reject path traversal and repo root "."; classify in-repo absolute path as repo mode.
  const p = project({ "a.js": "1\n" });
  assert.equal(run(ROOT, script("apply.mjs"), ["--dir", p, "--mode", "shared", "--check", "true", "--holdout-dir", "foo/../../outside"]).code, 1);
  assert.equal(run(ROOT, script("apply.mjs"), ["--dir", p, "--mode", "shared", "--check", "true", "--holdout-dir", "."]).code, 1);
  apply(p, "--mode", "shared", "--check", "true", "--holdout-dir", path.join(p, "secret-evals"));
  assert.deepEqual(json(p, ".claude/forge.json").holdout, { mode: "repo", dir: "secret-evals" });
  const deny = json(p, ".claude/settings.json").permissions.deny;
  // C3: Must cover prefixless/quoted/slash shell variants, not just `* secret-evals*`.
  assert.ok(deny.includes("Bash(*secret-evals/*)"), "must deny ./secret-evals/ and quoted paths in Bash");
  assert.ok(deny.includes("PowerShell(*secret-evals\\*)"), "must deny .\\secret-evals\\ in PowerShell");

  // C3 + I12: audit must fail holdout-unprotected when Write or Bash/PowerShell denies are missing,
  // or when denies live only in settings.local.json in shared mode.
  const weak = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    ".forge-holdouts/manifest.json": '{"version":1,"scenarios":[]}\n',
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", check: { command: "node -e 0" }, holdout: { mode: "repo", dir: ".forge-holdouts" } }),
    ".claude/settings.json": JSON.stringify({ permissions: { deny: ["Read(./.forge-holdouts/**)", "Edit(./.forge-holdouts/**)"] } }),
  });
  assert.ok(codes(weak, "error").includes("holdout-unprotected"), "missing Write/Bash/PowerShell denies must trigger holdout-unprotected");

  // I12: nested .claude/rules/sub/deep.md must be counted, and .claude/rules as a file must not crash.
  const nested = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\nAvoid `2026-12-28T15:20` timestamps.\n",
    "CLAUDE.md": "@AGENTS.md\n",
    ".claude/rules/sub/deep.md": "rule line ".repeat(900),
  });
  assert.ok(codes(nested, "warn").includes("unscoped-rules-bloat"), "nested unscoped rules must be detected");
  assert.ok(!codes(nested, "warn").includes("cache-buster-in-instructions"), "inline code example timestamp must not false-positive");

  const rulesFile = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    ".claude/rules": "not a directory\n",
  });
  assert.doesNotThrow(() => audit(rulesFile));
});

test("v0.5 double-check regressions: posix ~/.claude.json MCP lookup and nested holdout backslash deny rules (#1, #7)", () => {
  // #1: audit.mjs must read project-scoped mcpServers stored under POSIX forward-slash key in .claude.json.
  const cfgDir = temp("claude-cfg-mcp");
  const proj = project({ "a.js": "1\n", "AGENTS.md": "# App\n", "CLAUDE.md": "@AGENTS.md\n" });
  const posixProj = path.resolve(proj).split(path.sep).join("/");
  put(cfgDir, {
    ".claude.json": JSON.stringify({
      projects: {
        [posixProj]: { mcpServers: { filesystem: { command: "npx", env: { TOKEN: "never-leak-777" } } } },
      },
    }),
  });
  const res = run(ROOT, script("audit.mjs"), [proj], { env: { CLAUDE_CONFIG_DIR: cfgDir } });
  assert.ok(res.json().findings.some((f) => f.code === "mcp-bloat"), "must detect project-scoped MCP server under POSIX key");
  assert.doesNotMatch(res.out, /never-leak-777/);

  // #7: nested repo holdout folder must include Windows backslash deny rules too.
  const nested = project({ "a.js": "1\n" });
  apply(nested, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", "qa/holdouts");
  const deny = json(nested, ".claude/settings.json").permissions.deny;
  assert.ok(deny.includes("Bash(*qa/holdouts/*)"), "missing POSIX nested deny");
  assert.ok(deny.includes("PowerShell(*qa\\holdouts\\*)"), "missing Windows backslash nested deny");
});

test("v0.6 minor polish: apply preserves custom projectId & allows ..holdouts; audit requires hardened shell holdout denies and attributes local MCP file (Task 6)", () => {
  // 1. Preserve custom projectId on --holdout external, and allow valid dot-prefixed folder "..holdouts".
  const p = project({ "a.js": "1\n" });
  apply(p, "--mode", "shared", "--check", "node -e 0");
  put(p, { ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", check: { command: "node -e 0" }, holdout: { mode: "external", projectId: "custom-id-42" } }) });
  apply(p, "--mode", "shared", "--holdout", "external");
  assert.equal(json(p, ".claude/forge.json").holdout.projectId, "custom-id-42", "re-running --holdout external must preserve projectId");

  const dotDir = project({ "a.js": "1\n" });
  apply(dotDir, "--mode", "shared", "--check", "node -e 0", "--holdout-dir", "..holdouts");
  assert.deepEqual(json(dotDir, ".claude/forge.json").holdout, { mode: "repo", dir: "..holdouts" });

  // 2. Legacy weak shell deny `* .forge-holdouts*` alone without slash pattern must trigger holdout-unprotected.
  const weakShell = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    ".forge-holdouts/manifest.json": '{"version":1,"scenarios":[]}\n',
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", check: { command: "node -e 0" }, holdout: { mode: "repo", dir: ".forge-holdouts" } }),
    ".claude/settings.json": JSON.stringify({
      permissions: {
        deny: ["Read(./.forge-holdouts/**)", "Edit(./.forge-holdouts/**)", "Write(./.forge-holdouts/**)", "Bash(* .forge-holdouts*)", "PowerShell(* .forge-holdouts*)"],
      },
    }),
  });
  assert.ok(codes(weakShell, "error").includes("holdout-unprotected"), "legacy weak shell deny without slash pattern must be flagged");

  // 3. MCP server declared only in .claude/settings.local.json must report file ".claude/settings.local.json".
  const localMcp = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    ".claude/settings.local.json": JSON.stringify({ mcpServers: { filesystem: { command: "npx" } } }),
  });
  const mcpFinding = audit(localMcp).findings.find((f) => f.code === "mcp-bloat");
  assert.ok(mcpFinding, "expected mcp-bloat");
  assert.equal(mcpFinding.file, ".claude/settings.local.json");

  // 4. Personal-mode invalid arch in forge.local.json reports forge.local.json and rejects empty glob strings;
  //    disabled .mcp.json servers do not misattribute active local MCP servers.
  const persArch = project({ "a.js": "1\n", "AGENTS.md": "# App\n", "CLAUDE.md": "@AGENTS.md\n" });
  apply(persArch, "--mode", "personal", "--check", "node -e 0");
  put(persArch, {
    ".claude/forge.local.json": JSON.stringify({ version: 1, mode: "personal", check: { command: "node -e 0" }, arch: { ignore: ["  "] } }),
    ".mcp.json": JSON.stringify({ mcpServers: { disabledSrv: { command: "npx" } } }),
    ".claude/settings.local.json": JSON.stringify({ disabledMcpjsonServers: ["disabledSrv"], mcpServers: { filesystem: { command: "npx" } } }),
  });
  const persAudit = audit(persArch).findings;
  const archBad = persAudit.find((f) => f.code === "arch-config-invalid");
  assert.ok(archBad, "whitespace-only arch.ignore entry must trigger arch-config-invalid");
  assert.equal(archBad.file, ".claude/forge.local.json");
  const localAttr = persAudit.find((f) => f.code === "mcp-bloat");
  assert.equal(localAttr?.file, ".claude/settings.local.json", "disabled .mcp.json server must not claim source attribution");
});

test("holdoutDir resolves identical external path across git worktrees of the same repo", async () => {
  const { holdoutDir, locate } = await import("../templates/hooks/forge-common.mjs");
  const repo = project({ "a.js": "1\n" });
  const wt = path.join(path.dirname(repo), "wt-holdout");
  git(repo, "worktree", "add", "-q", "-b", "feat/h", wt);
  const baseHome = temp("holdout-home");
  const prev = process.env.BIEBER_FORGE_HOLDOUT_HOME;
  process.env.BIEBER_FORGE_HOLDOUT_HOME = baseHome;
  try {
    const p1 = holdoutDir(repo, locate(repo), {});
    const p2 = holdoutDir(wt, locate(wt), {});
    assert.ok(p1 && p1.startsWith(baseHome), p1);
    assert.equal(p1, p2, "worktrees of same repo must share external holdout dir");
    assert.equal(holdoutDir(repo, locate(repo), { holdout: false }), null);
  } finally {
    if (prev === undefined) delete process.env.BIEBER_FORGE_HOLDOUT_HOME; else process.env.BIEBER_FORGE_HOLDOUT_HOME = prev;
  }
});

test("audit: factory-doc-unlinked checks AGENTS.md in shared mode and CLAUDE.local.md in personal mode", () => {
  const shared = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    "docs/architecture.md": "# Arch\n",
  });
  apply(shared, "--mode", "shared", "--check", "true");
  assert.ok(codes(shared, "warn").includes("factory-doc-unlinked"));
  put(shared, { "AGENTS.md": "# App\nSee [arch](docs/architecture.md)\n" });
  assert.ok(!codes(shared, "warn").includes("factory-doc-unlinked"));

  const personal = project({ "a.js": "1\n" });
  apply(personal, "--mode", "personal", "--check", "true");
  put(personal, {
    "CLAUDE.local.md": "# Local\nSee [.claude/architecture.md](.claude/architecture.md)\n",
    ".claude/architecture.md": "# Arch\n",
  });
  assert.ok(!codes(personal, "warn").includes("factory-doc-unlinked"));
  put(personal, { "CLAUDE.local.md": "# Local\n" });
  assert.ok(codes(personal, "warn").includes("factory-doc-unlinked"));
});

/* ---- templates, format hook ---- */

test("an answered brief has no open question left, and a finished setup has no findings", () => {
  const t = (f) => fs.readFileSync(path.join(ROOT, "templates/files", f), "utf8");
  const answer = (s) => s.replace(/\[OPEN\]/g, "Answer:").replace(/\[FILL:[^\]]*\]/g, "text");
  assert.ok(t("project-brief.md").match(/\[OPEN\]/g).length > 10);
  const dir = project({ "a.js": "", "docs/project-brief.md": answer(t("project-brief.md")).replace("Status: draft", "Status: confirmed 2026-12-27"), "AGENTS.md": answer(t("AGENTS.md")), "CLAUDE.md": "@AGENTS.md\n" });
  apply(dir, "--mode", "shared", "--check", "true");
  const a = audit(dir); assert.deepEqual(a.findings, []); assert.equal(a.briefConfirmed, true); assert.equal(a.mode, "shared");
});

test("factory templates exist, carry REQ-01 traceability, and have no broken placeholders when filled", () => {
  for (const name of ["architecture.md", "design-system.md", "roadmap.md", "HANDOFF.md"]) {
    const file = path.join(ROOT, "templates/files", name);
    assert.ok(fs.existsSync(file), `${name} must exist`);
    assert.ok(fs.readFileSync(file, "utf8").trim().length > 100, `${name} must be non-empty`);
  }
  const brief = fs.readFileSync(path.join(ROOT, "templates/files/project-brief.md"), "utf8");
  assert.match(brief, /REQ-01/);
});

test("the format hook runs the project's own tool, never downloads, and leaves other files alone", () => {
  const tool = "#!/usr/bin/env node\nconst fs=require('fs');const f=process.argv.at(-1);if(fs.readFileSync(f,'utf8')==='bad'){console.error('syntax');process.exit(1)}fs.writeFileSync(f,'formatted')";
  const dir = project({ "node_modules/.bin/fmt": tool, "node_modules/.bin/fmt.cjs": tool, "node_modules/.bin/fmt.cmd": '@node "%~dp0\\fmt.cjs" %*\r\n' });
  fs.chmodSync(path.join(dir, "node_modules/.bin/fmt"), 0o755);
  apply(dir, "--mode", "shared", "--format", "js=npx --no fmt --write {file}", "--format", "ts=npx not-installed-anywhere {file}");
  const hook = (file) => run(dir, path.join(dir, ".claude/hooks/forge-format.mjs"), [], { input: JSON.stringify({ tool_input: { file_path: file } }) });
  const write = (name, body, where = dir) => { const f = path.join(where, name); fs.writeFileSync(f, body); return f; };
  const odd = write("a $(touch pwned); b.js", "x"); assert.equal(hook(odd).code, 0); assert.equal(fs.readFileSync(odd, "utf8"), "formatted"); assert.ok(!fs.existsSync(path.join(dir, "pwned")));
  const bad = hook(write("bad.js", "bad")); assert.equal(bad.code, 2); assert.match(bad.err, /syntax/);
  for (const f of [write("a.txt", "x"), write("o.js", "x", temp("else")), write("b.ts", "x")]) { assert.equal(hook(f).code, 0); assert.equal(fs.readFileSync(f, "utf8"), "x"); }
});

test("the hooks need nothing from this plugin", () => {
  for (const f of fs.readdirSync(path.join(ROOT, "templates/hooks"))) {
    for (const m of fs.readFileSync(path.join(ROOT, "templates/hooks", f), "utf8").matchAll(/from "([^"]+)"/g)) assert.match(m[1], /^(node:|\.\/forge-)/);
  }
});

test("audit v0.7: validates guard, testIntegrity, and ui configs and flags roadmap DAG cycles and unknown dependencies", () => {
  const dir = project({
    "AGENTS.md": "Read docs/roadmap.md when needed.\n",
    "docs/roadmap.md": `# Roadmap\nStatus: approved\n## Milestones\n### M1 — Core\n| Slice | Goal | Depends | Status |\n| --- | --- | --- | --- |\n| S1.1 | A | S1.2 | todo |\n| S1.2 | B | S1.1 | todo |\n| S1.3 | C | S9.9 | todo |\n`,
  });
  apply(dir, "--mode", "shared", "--check", "true");
  put(dir, {
    ".claude/forge.json": JSON.stringify({
      version: 1,
      mode: "shared",
      check: { command: "true" },
      guard: { allowPaths: [123] },
      testIntegrity: { maxMutants: 99 },
      ui: { timeoutSeconds: 2 },
    }),
  });
  const bad = audit(dir);
  const codes = bad.findings.map((f) => f.code);
  assert.ok(codes.includes("guard-config-invalid"), JSON.stringify(codes));
  assert.ok(codes.includes("test-integrity-config-invalid"), JSON.stringify(codes));
  assert.ok(codes.includes("ui-config-invalid"), JSON.stringify(codes));
  assert.ok(codes.includes("roadmap-dag-cycle"), JSON.stringify(codes));
  assert.ok(codes.includes("roadmap-dep-unknown"), JSON.stringify(codes));

  // Valid configs + valid DAG clear all 5 errors.
  put(dir, {
    ".claude/forge.json": JSON.stringify({
      version: 1,
      mode: "shared",
      check: { command: "true" },
      guard: { secrets: true, exfiltration: true, allowPaths: ["tests/fixtures/**"] },
      testIntegrity: { forbidWeakening: true, mutate: false, maxMutants: 6, minKillRate: 0.5 },
      ui: { tokenFiles: ["src/tokens.css"], forbidRawColors: true, timeoutSeconds: 120 },
    }),
    "docs/roadmap.md": `# Roadmap\nStatus: approved\n## Milestones\n### M1 — Core\n| Slice | Goal | Depends | Paths | Status |\n| --- | --- | --- | --- | --- |\n| S1.1 | A | - | src/a/** | todo |\n| S1.2 | B | S1.1 | src/b/** | todo |\n`,
  });
  const good = audit(dir);
  const goodCodes = good.findings.map((f) => f.code);
  for (const code of ["guard-config-invalid", "test-integrity-config-invalid", "ui-config-invalid", "roadmap-dag-cycle", "roadmap-dep-unknown"]) {
    assert.ok(!goodCodes.includes(code), `unexpected ${code}: ${JSON.stringify(good.findings)}`);
  }
});

test("v0.8: apply --gemini syncs GEMINI.md idempotently in shared mode and rejects personal mode", () => {
  const dir = project({ "a.js": "1\n", "AGENTS.md": "# App\n", "CLAUDE.md": "@AGENTS.md\n" });
  const r1 = apply(dir, "--mode", "shared", "--check", "true", "--gemini");
  assert.ok(fs.existsSync(path.join(dir, "GEMINI.md")), "GEMINI.md should be created");
  assert.equal(fs.readFileSync(path.join(dir, "GEMINI.md"), "utf8").trim(), "@AGENTS.md");
  assert.ok(r1.files.some((f) => f.file === "GEMINI.md" && f.change === "create"));

  // Existing user content in GEMINI.md is preserved when appending @AGENTS.md, and repeat run is idempotent.
  const existing = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    "GEMINI.md": "# Custom Gemini Notes\nKeep answers concise.\n",
  });
  const r2 = apply(existing, "--mode", "shared", "--check", "true", "--gemini");
  const content2 = fs.readFileSync(path.join(existing, "GEMINI.md"), "utf8");
  assert.match(content2, /# Custom Gemini Notes/);
  assert.match(content2, /Keep answers concise\./);
  assert.match(content2, /(?:^|\r?\n)@AGENTS\.md(?:\r?\n|$)/);
  assert.ok(r2.files.some((f) => f.file === "GEMINI.md" && f.change === "update"));

  const r3 = apply(existing, "--mode", "shared", "--gemini");
  assert.equal(fs.readFileSync(path.join(existing, "GEMINI.md"), "utf8"), content2);
  assert.ok(r3.files.some((f) => f.file === "GEMINI.md" && f.change === "same"));

  // Personal mode rejects --gemini cleanly.
  const pers = project({ "a.js": "1\n" });
  const fail = run(ROOT, script("apply.mjs"), ["--dir", pers, "--mode", "personal", "--check", "true", "--gemini"]);
  assert.notEqual(fail.code, 0, "apply --gemini must fail in personal mode");
  assert.match(fail.err + fail.out, /shared/i);
});

test("v0.8: audit detects gemini-md-unlinked, arch-dir-undocumented (ignoring broad src/**), and req-done-untested", () => {
  // 1. gemini-md-unlinked
  const gProj = project({
    "a.js": "1\n",
    "AGENTS.md": "# App\n",
    "CLAUDE.md": "@AGENTS.md\n",
    "GEMINI.md": "# Gemini rules only\n",
  });
  apply(gProj, "--mode", "shared", "--check", "true");
  assert.ok(codes(gProj, "error").includes("gemini-md-unlinked"), `expected gemini-md-unlinked: ${JSON.stringify(audit(gProj).findings)}`);
  apply(gProj, "--mode", "shared", "--gemini");
  assert.ok(!codes(gProj, "error").includes("gemini-md-unlinked"), "linked GEMINI.md must clear gemini-md-unlinked");

  // 2. arch-dir-undocumented: new src/billing/ (>= 2 source files) flagged even with broad src/** layer rule
  const archProj = project({
    "AGENTS.md": "# App\nSee [arch](docs/architecture.md)\n",
    "CLAUDE.md": "@AGENTS.md\n",
    "docs/architecture.md": "# Architecture\nModules: `src/core/` handles domain logic.\n",
    "src/core/a.js": "export const a = 1;\n",
    "src/core/b.js": "export const b = 2;\n",
    "src/billing/invoice.js": "export const inv = 1;\n",
    "src/billing/tax.js": "export const tax = 2;\n",
  });
  apply(archProj, "--mode", "shared", "--check", "true");
  put(archProj, {
    ".claude/forge.json": JSON.stringify({
      version: 1,
      mode: "shared",
      check: { command: "true" },
      arch: {
        layers: [
          { from: "src/**", forbid: ["tests/**"] },
          { from: "src/core/**", forbid: ["src/infra/**"] },
        ],
      },
    }),
  });
  const archWarn = audit(archProj).findings.filter((f) => f.code === "arch-dir-undocumented");
  assert.equal(archWarn.length, 1, `expected only src/billing flagged: ${JSON.stringify(archWarn)}`);
  assert.equal(archWarn[0].file, "src/billing");

  // Clears when specifically named in arch.layers
  put(archProj, {
    ".claude/forge.json": JSON.stringify({
      version: 1,
      mode: "shared",
      check: { command: "true" },
      arch: {
        layers: [
          { from: "src/core/**", forbid: ["src/infra/**"] },
          { from: "src/billing/**", forbid: ["src/infra/**"] },
        ],
      },
    }),
  });
  assert.ok(!codes(archProj, "warn").includes("arch-dir-undocumented"), "specific arch.layers entry must clear warning");

  // Clears when excluded via arch.ignore
  put(archProj, {
    ".claude/forge.json": JSON.stringify({
      version: 1,
      mode: "shared",
      check: { command: "true" },
      arch: {
        ignore: ["src/billing/**"],
        layers: [{ from: "src/core/**", forbid: ["src/infra/**"] }],
      },
    }),
  });
  assert.ok(!codes(archProj, "warn").includes("arch-dir-undocumented"), "arch.ignore must clear warning");

  // Clears when documented in docs/architecture.md
  put(archProj, {
    ".claude/forge.json": JSON.stringify({
      version: 1,
      mode: "shared",
      check: { command: "true" },
      arch: { layers: [{ from: "src/core/**", forbid: ["src/infra/**"] }] },
    }),
    "docs/architecture.md": "# Architecture\nModules: `src/core/` and `src/billing/`.\n",
  });
  assert.ok(!codes(archProj, "warn").includes("arch-dir-undocumented"), "mentioning src/billing in architecture.md must clear warning");

  // 3. req-done-untested: done slice with feat(S1.1): commit touching zero test files, zero holdouts, zero passing loop runs
  const traceProj = project({
    "AGENTS.md": "# App\nSee [roadmap](docs/roadmap.md)\n",
    "CLAUDE.md": "@AGENTS.md\n",
    "docs/project-brief.md": "# Brief\nStatus: confirmed 2026-12-29\n- REQ-01: Checkout flow\n",
    "docs/roadmap.md": `# Roadmap\nStatus: approved\n## Milestones\n### M1 — Core\n| Slice | Goal | Requirements | Risk | Status |\n| --- | --- | --- | --- | --- |\n| S1.1 | Checkout | REQ-01 | medium | done |\n`,
  });
  apply(traceProj, "--mode", "shared", "--check", "true");
  put(traceProj, { "src/checkout.js": "export const total = () => 10;\n" });
  git(traceProj, "add", "src/checkout.js");
  git(traceProj, "commit", "-m", "feat(S1.1): implement checkout without tests");

  const untested = audit(traceProj).findings.filter((f) => f.code === "req-done-untested");
  assert.equal(untested.length, 1, `expected req-done-untested for S1.1: ${JSON.stringify(audit(traceProj).findings)}`);
  assert.match(untested[0].message, /S1\.1/);

  // Clears once a feat(S1.1): commit touches a test file
  put(traceProj, { "tests/checkout.test.mjs": "import assert from 'node:assert'; assert.ok(true);\n" });
  git(traceProj, "add", "tests/checkout.test.mjs");
  git(traceProj, "commit", "-m", "feat(S1.1): add checkout unit test");
  assert.ok(!codes(traceProj, "warn").includes("req-done-untested"), "adding test file in S1.1 commit must clear req-done-untested");

  // 4. Review regressions (I13, M5): arch-dir-undocumented ignores src/__tests__/ & src/__mocks__/, and apply --prepare --gemini does not write GEMINI.md
  put(archProj, {
    "src/__tests__/a.test.js": "export const t1 = 1;\n",
    "src/__tests__/b.test.js": "export const t2 = 2;\n",
    "src/__mocks__/m1.js": "export const m1 = 1;\n",
    "src/__mocks__/m2.js": "export const m2 = 2;\n",
  });
  assert.ok(!codes(archProj, "warn").includes("arch-dir-undocumented"), "src/__tests__ and src/__mocks__ must not trigger arch-dir-undocumented");

  const prepProj = project({ "a.js": "1\n", "AGENTS.md": "# App\n" });
  apply(prepProj, "--mode", "shared", "--prepare", "--gemini");
  assert.ok(!fs.existsSync(path.join(prepProj, "GEMINI.md")), "--prepare --gemini must not write GEMINI.md yet");
});

