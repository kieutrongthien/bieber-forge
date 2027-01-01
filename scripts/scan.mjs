// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// Read-only look at a project. Prints JSON. Never prints the contents of env files.
import path from "node:path";
import { audit } from "./audit.mjs";
import { baseline } from "./baseline.mjs";
import { exists, git, listFiles, main, onPath, print, readText } from "./lib.mjs";

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte|php|java|kt|rs|go|py|rb|cs|swift|dart|c|cc|cpp|h|gd|tscn|sql|html|css|scss)$/i;
const RISK = /(^|[/.\-_])(auth\w*|login|security|permissions?|payments?|billing|checkout|invoic\w*|payroll|refunds?|wallets?|orders?|migrations?|tenants?|tenancy|crypto|password\w*)([/.\-_]|$)/i;
const MANIFEST = /(^|\/)(package\.json|composer\.json|pom\.xml|build\.gradle(\.kts)?|Cargo\.toml|go\.mod|pyproject\.toml|Makefile|justfile|project\.godot)$/;

/** Reads a manifest without giving up on the project when one is broken. */
function manifest(dir, file, broken) {
  const text = readText(path.join(dir, file));
  if (text === null) return {};
  try { return JSON.parse(text.replace(/^\uFEFF/, "")) ?? {}; } catch { broken?.add(file); return {}; }
}

export function detectStacks(dir, files, broken) {
  const stacks = new Set();
  const has = (re) => files.some((f) => re.test(f));
  const pkgs = files.filter((f) => /(^|\/)package\.json$/.test(f)).slice(0, 60).map((f) => manifest(dir, f, broken));
  const deps = new Set(pkgs.flatMap((p) => Object.keys({ ...p.dependencies, ...p.devDependencies })));
  if (pkgs.length) stacks.add("node");
  if (deps.has("typescript") || has(/(^|\/)tsconfig[^/]*\.json$/)) stacks.add("typescript");
  for (const d of ["react", "vue", "nuxt", "next", "svelte", "@nestjs/core", "express", "zmp-sdk", "electron"]) {
    if (deps.has(d)) stacks.add(d);
  }
  if (["react", "vue", "nuxt", "next", "svelte"].some((d) => stacks.has(d))) stacks.add("web");
  if (has(/(^|\/)composer\.json$/)) stacks.add("php");
  if (has(/(^|\/)artisan$/)) { stacks.add("laravel"); stacks.add("web"); }
  if (has(/(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/)) stacks.add("java");
  if (has(/(^|\/)Cargo\.toml$/)) stacks.add("rust");
  if (has(/(^|\/)go\.mod$/)) stacks.add("go");
  if (has(/(^|\/)(pyproject\.toml|requirements\.txt|setup\.py)$/)) stacks.add("python");
  if (has(/(^|\/)project\.godot$/)) stacks.add("godot");
  if (has(/(^|\/)(Dockerfile|docker-compose[^/]*\.ya?ml|compose\.ya?ml)$/)) stacks.add("docker");
  return [...stacks];
}

/** Commands of the root and of manifests up to two folders down, such as backend/ and frontend/. */
function localCommands(dir, files, broken) {
  const found = [];
  const add = (folder, run, from, does) => found.push({ run: folder ? `cd ${/\s/.test(folder) ? `"${folder}"` : folder} && ${run}` : run, ...(does ? { does } : {}), from });
  const manifests = files.filter((f) => MANIFEST.test(f) && f.split("/").length <= 3).sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
  const mavenRoots = manifests.filter((f) => f.endsWith("pom.xml")).map((f) => path.posix.dirname(f));
  for (const f of manifests) {
    const folder = path.posix.dirname(f) === "." ? "" : path.posix.dirname(f);
    const here = (name) => exists(dir, folder, name);
    const name = path.posix.basename(f);
    if (name === "package.json") {
      const pm = [folder, ""].map((d) => (exists(dir, d, "pnpm-lock.yaml") ? "pnpm" : exists(dir, d, "yarn.lock") ? "yarn" : exists(dir, d, "bun.lockb") || exists(dir, d, "bun.lock") ? "bun" : null)).find(Boolean) ?? "npm";
      for (const [script, body] of Object.entries(manifest(dir, f, broken).scripts ?? {})) add(folder, `${pm} run ${script}`, f, body);
    } else if (name === "composer.json") {
      for (const script of Object.keys(manifest(dir, f, broken).scripts ?? {})) if (!/^(pre|post)-/.test(script)) add(folder, `composer ${script}`, f);
      if (here("artisan")) add(folder, "php artisan test", "artisan (guess)");
    } else if (name === "Makefile" || name === "justfile") {
      for (const m of (readText(path.join(dir, f)) ?? "").matchAll(/^([a-zA-Z][\w-]*):(?!=)/gm)) add(folder, `${name === "Makefile" ? "make" : "just"} ${m[1]}`, f);
    } else if (name === "pom.xml") {
      if (mavenRoots.some((r) => r !== path.posix.dirname(f) && (r === "." || f.startsWith(`${r}/`)))) continue; // a module
      add(folder, here("mvnw") ? "./mvnw test" : "mvn test", `${f} (guess)`);
    } else if (name.startsWith("build.gradle")) add(folder, here("gradlew") ? "./gradlew check" : "gradle check", `${f} (guess)`);
    else if (name === "Cargo.toml" && !(folder && exists(dir, "Cargo.toml"))) add(folder, "cargo test --workspace", `${f} (guess)`);
    else if (name === "go.mod") add(folder, "go test ./...", `${f} (guess)`);
    else if (name === "project.godot") add(folder, "godot --headless --import --quit", `${f} (guess, checks that the project loads)`);
  }
  return found.slice(0, 80);
}

/** Shell lines from GitHub, GitLab and Jenkins files. A rough reader, good enough to see what CI runs. */
export function ciCommands(text, kind) {
  if (kind === "jenkins") return [...text.matchAll(/\b(?:sh|bat|powershell)\b[\s(]*(?:script:\s*)?('''|"""|'|")([\s\S]*?)\1/g)].flatMap((m) => m[2].split("\n")).map((l) => l.trim()).filter(Boolean);
  const key = kind === "github" ? /^(\s*)(?:-\s*)?run:\s*(.*)$/ : /^(\s*)(?:before_script|script|after_script):\s*(.*)$/;
  const lines = text.split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(key);
    if (!m) continue;
    const rest = m[2].replace(/\s+#.*$/, "").trim();
    if (rest && !/^[|>][-+]?\d*$/.test(rest)) { out.push(rest.replace(/^\[|\]$/g, "")); continue; }
    const indent = lines[i].search(/\S/);
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim()) continue;
      const deeper = lines[j].search(/\S/);
      if (deeper < indent || (deeper === indent && !/^\s*-\s/.test(lines[j])) || (kind === "github" && deeper === indent)) break;
      const line = lines[j].trim().replace(/^-\s+/, "").replace(/^(['"])(.*)\1$/, "$2");
      if (line && !line.startsWith("#") && !/^[|>][-+]?$/.test(line)) out.push(line);
    }
  }
  return out;
}

export function scan(dir) {
  const files = listFiles(dir);
  const broken = new Set();
  const code = files.filter((f) => CODE.test(f) && !f.startsWith(".claude/"));
  const tests = code.filter((f) => /(^|\/)(tests?|__tests__|spec|e2e)\/|[._-](test|spec)\.|Tests?\.(java|php|cs|kt)$/i.test(f));
  const isRepo = git(dir, "rev-parse", "--is-inside-work-tree") === "true";
  const commits = isRepo ? Number(git(dir, "rev-list", "--count", "HEAD") ?? 0) : 0;
  const authors = commits ? new Set((git(dir, "log", "--format=%ae", "-n", "2000") ?? "").split("\n").filter(Boolean)).size : 0;
  const risk = {};
  for (const f of code) {
    // PaymentController.php reads as Payment-Controller.php
    if (RISK.test(f.replace(/([a-z0-9])([A-Z])/g, "$1-$2"))) { const d = path.posix.dirname(f); (risk[d] ??= []).push(path.posix.basename(f)); }
  }
  const ci = files.map((f) => [f, /^\.github\/workflows\/.+\.ya?ml$/.test(f) ? "github" : /(^|\/)\.gitlab-ci\.yml$/.test(f) ? "gitlab" : /(^|\/)Jenkinsfile[^/]*$/.test(f) ? "jenkins" : null]).filter(([, kind]) => kind);
  const stacks = detectStacks(dir, files, broken);
  const local = localCommands(dir, files, broken);
  return {
    dir,
    kind: code.length === 0 ? "new" : "existing",
    git: { isRepo, commits, authors, branch: isRepo ? git(dir, "branch", "--show-current") : null,
      root: isRepo ? git(dir, "rev-parse", "--show-toplevel") : null,
      remote: isRepo ? (git(dir, "remote", "get-url", "origin") ?? "").replace(/\/\/[^@/]+@/, "//") || null : null,
      dirty: isRepo ? Boolean(git(dir, "status", "--porcelain")) : null },
    stacks,
    counts: { files: files.length, code: code.length, tests: tests.length },
    commands: { local, ci: ci.flatMap(([f, kind]) => ciCommands(readText(path.join(dir, f)) ?? "", kind).map((run) => ({ run, from: f }))).slice(0, 60) },
    brokenManifests: [...broken],
    docs: files.filter((f) => /\.(md|mdx|adoc)$/i.test(f)).slice(0, 60),
    riskFolders: Object.entries(risk).sort((a, b) => b[1].length - a[1].length).slice(0, 25).map(([folder, list]) => ({ folder, files: list.length, examples: list.slice(0, 3) })),
    tools: { node: process.version, platform: process.platform, claude: onPath("claude"), codex: onPath("codex"), antigravity: onPath("agy"), git: onPath("git") },
    codeIndex: [[".codegraph", "CodeGraph"], [".serena", "Serena"]].filter(([f]) => exists(dir, f)).map(([, name]) => name),
    baseline: code.length ? baseline(dir, { files }).map(({ want, ...p }) => p) : [],
    setup: audit(dir),
  };
}

if (process.argv[1]?.endsWith("scan.mjs")) main(() => print(scan(path.resolve(process.argv[2] ?? "."))));
