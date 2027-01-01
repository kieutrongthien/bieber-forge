// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// The hooks inside Codex and Antigravity. The inputs for Antigravity have the fields that version 1.6.7 sent in real
// sessions on 2 January 2027. Those for Codex follow its documents only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { audit } from "../scripts/audit.mjs";
import { readPatch } from "../templates/hooks/forge-host.mjs";
import { ROOT, apply, commit, git, project, put, run, script } from "./helpers.mjs";

const KEY = `sk-ant-${"a1B2c3D4e5F6".repeat(3)}`; // forge-guard-ignore
const json = (dir, f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
const CHECK = 'require("fs").existsSync("BAD") ? (console.log("boom at line 7"), process.exit(1)) : 0';
const HOSTS = ["--host", "codex", "--host", "antigravity"];

function hosted(...args) {
  const dir = project({ "check.cjs": CHECK, "src/a.js": "1", "src/pay/b.js": "1", ".env": "TOKEN=x\n", ".gitignore": ".env\n.claude/HANDOFF.md\n" });
  apply(dir, "--mode", "shared", "--check", "node check.cjs", ...HOSTS, ...args);
  commit(dir);
  return dir;
}

/** Starts the hook as the tool does: the command from its file, in a shell, from the folder that the tool uses. */
function call(dir, host, event, input, { tool, cwd } = {}) {
  const file = host === "codex" ? ".codex/hooks.json" : ".agents/hooks.json";
  const groups = host === "codex" ? json(dir, file).hooks[event] : json(dir, file)["bieber-forge"][event];
  const group = groups.find((g) => !g.matcher || !tool || new RegExp(g.matcher).test(tool));
  if (!group) return null;
  const h = group.hooks?.[0] ?? group;
  const windows = process.platform === "win32";
  const r = spawnSync((windows && h.commandWindows) || h.command, { shell: true, cwd: host === "codex" ? (windows ? dir : cwd ?? dir) : path.join(dir, ".agents"), encoding: "utf8", input: JSON.stringify(input), env: { ...process.env, CLAUDE_PROJECT_DIR: "", CLAUDECODE: "" } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const codex = (dir, tool, command, o) => call(dir, "codex", "PreToolUse", { session_id: "s", cwd: o?.cwd ?? dir, hook_event_name: "PreToolUse", tool_name: tool, tool_input: { command } }, { tool, ...o })?.hookSpecificOutput?.permissionDecision ?? "allow";
const agy = (dir, name, args) => call(dir, "antigravity", "PreToolUse", { conversationId: "c", workspacePaths: [dir], cwd: dir, hookEventName: "PreToolUse", toolCall: { id: "1", name, args }, stepIdx: 1 }, { tool: name })?.decision ?? "allow";

test("hosts: a patch is read file by file", () => {
  const files = readPatch("*** Begin Patch\n*** Add File: a.js\n+one\n+two\n*** Update File: b.js\n*** Move to: c.js\n@@\n-old\n+new\n*** Delete File: d.js\n*** End Patch");
  assert.deepEqual(files, [{ kind: "add", file: "a.js", added: "one\ntwo" }, { kind: "update", file: "b.js", added: "new" }, { kind: "update", file: "c.js", added: "new" }, { kind: "delete", file: "d.js", added: "" }], "a moved file counts under both names");
});

test("hosts: the guard stops secrets and env files in Codex, also from a folder inside the project", () => {
  const dir = hosted();
  const patch = (file, line) => `*** Begin Patch\n*** Update File: ${file}\n@@\n-1\n+${line}\n*** End Patch`;
  assert.equal(codex(dir, "apply_patch", patch("src/a.js", `const k = "${KEY}"`)), "deny");
  assert.equal(codex(dir, "apply_patch", patch(".env", "TOKEN=y")), "deny");
  assert.equal(codex(dir, "apply_patch", patch("src/a.js", "2")), "allow");
  assert.equal(codex(dir, "Bash", "cat ../.env", { cwd: path.join(dir, "src") }), "deny");
  assert.equal(codex(dir, "Bash", "cd src; cat a.js"), "allow");
  assert.match(call(dir, "codex", "PreToolUse", { cwd: dir, tool_name: "Bash", tool_input: { cmd: ["x"] } }, { tool: "Bash" }).systemMessage, /cannot read this kind of tool call/);
});

test("hosts: the guard in Antigravity, with today's and older names of its tools", () => {
  const dir = hosted("--red", "src/pay/**");
  for (const [name, args, wanted] of [
    ["run_command", { CommandLine: "cat .env", WaitMsBeforeAsync: 1 }, "deny"],
    ["run_command", { CommandLine: "cat a.js" }, "allow"],
    ["read_file", { Path: path.join(dir, ".env") }, "deny"],
    ["view_file", { AbsolutePath: path.join(dir, ".env") }, "deny"],
    ["write_file", { Path: path.join(dir, "src/a.js"), Content: KEY }, "deny"],
    ["replace_file_content", { TargetFile: path.join(dir, "src/a.js"), ReplacementContent: KEY }, "deny"],
    ["edit_file", { Path: path.join(dir, "src/a.js"), Target: "1", Replacement: "2" }, "allow"],
    ["edit_file", { Path: path.join(dir, "src/pay/b.js"), Target: "1", Replacement: "2" }, "force_ask"],
    ["read_file", { Path: path.join(dir, "src/pay/b.js") }, "allow"],
    ["read_file", { Somewhere: "x" }, "force_ask"],
    ["search_web", { query: "x" }, "allow"],
  ]) assert.equal(agy(dir, name, args), wanted, `${name} ${JSON.stringify(args)}`);
});

test("hosts: a failing check keeps both tools at work, and the user is told when it cannot be repaired", () => {
  const dir = hosted();
  const stop = (host, more = {}) => call(dir, host, "Stop", host === "codex" ? { session_id: "s", cwd: dir, hook_event_name: "Stop", stop_hook_active: false } : { conversationId: "c", workspacePaths: [dir], cwd: dir, hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", fullyIdle: true, ...more });
  const begin = (host) => call(dir, host, "SessionStart", host === "codex" ? { session_id: "s", cwd: dir, source: "startup" } : { conversationId: "c", workspacePaths: [dir], cwd: dir });
  begin("codex"); begin("antigravity");
  assert.deepEqual(stop("codex"), {});
  assert.deepEqual(stop("antigravity"), {});
  put(dir, { BAD: "" });
  const c = stop("codex");
  assert.equal(c.decision, "block"); assert.match(c.reason, /The project check failed[\s\S]*boom at line 7/);
  assert.deepEqual(stop("antigravity", { terminationReason: "USER_CANCELED" }), {});
  const first = stop("antigravity");
  assert.equal(first.decision, "continue"); assert.match(first.reason, /boom at line 7/);
  stop("antigravity");
  const last = stop("antigravity");
  assert.equal(last.decision, "continue"); assert.match(last.reason, /^Tell the user this[\s\S]*NOT verified/);
  assert.deepEqual(stop("antigravity"), {}, "and then it may stop");
});

test("hosts: an edit in a worktree follows the red zone and the check of that worktree", () => {
  const dir = hosted("--red", "src/pay/**");
  const tree = path.join(dir, ".claude/worktrees/two");
  git(dir, "worktree", "add", "-q", "-b", "two", tree);
  const stop = (host) => call(dir, host, "Stop", host === "codex" ? { session_id: "s", cwd: dir, hook_event_name: "Stop" } : { conversationId: "c", workspacePaths: [dir], cwd: dir, terminationReason: "NO_TOOL_CALL" });
  assert.equal(agy(dir, "edit_file", { Path: path.join(tree, "src/pay/b.js"), Target: "1", Replacement: "2" }), "force_ask");
  assert.equal(agy(dir, "write_file", { Path: path.join(tree, "src/new/c.js"), Content: "2" }), "allow");
  assert.equal(codex(dir, "apply_patch", `*** Begin Patch\n*** Add File: ${path.join(tree, "BAD")}\n+x\n*** End Patch`), "allow");
  put(tree, { BAD: "x" });
  for (const r of [stop("antigravity"), stop("codex")]) assert.match(r.reason, /^In .*two: The project check failed[\s\S]*boom at line 7/);
  fs.rmSync(path.join(tree, "BAD"));
  assert.deepEqual(stop("codex"), {});
});

test("hosts: edited files are formatted, and a new session hears of open work", () => {
  const dir = hosted("--format", "js=node fmt.cjs {file}");
  put(dir, { "fmt.cjs": 'const fs=require("fs"),f=process.argv[2];if(fs.readFileSync(f,"utf8").includes("broken")){console.error("cannot parse");process.exit(1)}fs.appendFileSync(f,"//ok")', "docs/work/login.md": "# Login\nStatus: approved 2027-01-01\n## Now\nwrite the form\n" });
  call(dir, "codex", "PostToolUse", { cwd: dir, tool_name: "apply_patch", tool_input: { command: "*** Begin Patch\n*** Update File: src/a.js\n+1\n*** Delete File: gone.js\n*** End Patch" } });
  assert.equal(fs.readFileSync(path.join(dir, "src/a.js"), "utf8"), "1//ok");
  put(dir, { "src/c.js": "broken" });
  const r = call(dir, "antigravity", "PostToolUse", { cwd: dir, workspacePaths: [dir], toolCall: { name: "write_file", args: { Path: path.join(dir, "src/c.js") } } });
  assert.match(r.overwriteResult, /^The edit was made\. Formatting src.c\.js failed[\s\S]*cannot parse/);
  assert.match(call(dir, "codex", "SessionStart", { cwd: dir, source: "startup" }).hookSpecificOutput.additionalContext, /Login[\s\S]*Next: write the form/);
  assert.match(call(dir, "antigravity", "SessionStart", { cwd: dir, workspacePaths: [dir] }).injectSteps[0].systemMessage.systemMessage, /Next: write the form/);
});

test("hosts: what others wrote stays, a second run changes nothing, and none takes ours out again", () => {
  const dir = project({ "a.js": "1", ".codex/hooks.json": '{"description":"mine","hooks":{"Stop":[{"hooks":[{"type":"command","command":"mine"}]}]}}', ".agents/hooks.json": '{"team":{"Stop":[{"command":"theirs"}]}}' });
  apply(dir, "--mode", "shared", "--check", "none", "--guard", "off", ...HOSTS);
  assert.equal(json(dir, ".codex/hooks.json").hooks.Stop[0].hooks[0].command, "mine");
  assert.deepEqual(Object.keys(json(dir, ".agents/hooks.json")["bieber-forge"]), ["SessionStart"], "what is switched off is not wired");
  assert.match(fs.readFileSync(path.join(dir, ".codex/agents/bieber-forge-reviewer.toml"), "utf8"), /^name = "bieber-forge-reviewer"$[\s\S]*You review work you did not write/m);
  assert.ok(apply(dir).files.every((f) => f.change === "same"), "remembered in forge.json");
  apply(dir, "--host", "none");
  assert.deepEqual([json(dir, ".codex/hooks.json"), json(dir, ".agents/hooks.json")], [{ description: "mine", hooks: { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] } }, { team: { Stop: [{ command: "theirs" }] } }]);
  assert.ok(!fs.existsSync(path.join(dir, ".agents/agents/bieber-forge-reviewer.md")));
  assert.equal(run(dir, script("apply.mjs"), ["--dir", dir, "--host", "cursor"]).code, 1);
  const broken = project({ "a.js": "1", ".agents/hooks.json": "{broken" });
  assert.equal(run(broken, script("apply.mjs"), ["--dir", broken, "--mode", "shared", "--check", "none", ...HOSTS]).code, 1);
  assert.equal(fs.readFileSync(path.join(broken, ".agents/hooks.json"), "utf8"), "{broken");
  assert.ok(!fs.existsSync(path.join(broken, ".claude")), "stops before it writes anything");
});

test("hosts: a personal setup stays out of git, and the audit sees a host that is not wired", () => {
  const dir = project({ "a.js": "1" });
  apply(dir, "--mode", "personal", "--check", "none", ...HOSTS);
  assert.equal(git(dir, "status", "--porcelain"), "");
  const shared = hosted();
  assert.ok(!audit(shared).findings.some((f) => f.code === "host-not-wired"));
  fs.rmSync(path.join(shared, ".codex/hooks.json"));
  assert.match(audit(shared).findings.find((f) => f.code === "host-not-wired").message, /codex/);
});

test("the plugin in Codex and Antigravity: same version, rules at the start, and no skill that starts unasked", () => {
  const read = (f) => json(ROOT, f);
  const { version } = read(".claude-plugin/plugin.json");
  for (const f of [".codex-plugin/plugin.json", ".antigravity-plugin/plugin.json"]) assert.equal(read(f).version, version, f);
  for (const name of fs.readdirSync(path.join(ROOT, "skills"))) {
    const text = fs.readFileSync(path.join(ROOT, "skills", name, "SKILL.md"), "utf8");
    const policy = path.join(ROOT, "skills", name, "agents/openai.yaml");
    if (/^disable-model-invocation: true$/m.test(text)) assert.match(fs.readFileSync(policy, "utf8"), /allow_implicit_invocation: false/, name);
    else assert.ok(!fs.existsSync(policy), name);
    if (text.includes("${CLAUDE_PLUGIN_ROOT}/")) assert.match(text, /two levels above/, `${name}: other tools do not fill in the path`);
  }
  const dir = project({ "docs/work/login.md": "# Login\nStatus: approved 2027-01-01\n## Now\nwrite the form\n" });
  const start = (args, input, env) => spawnSync("node", [path.join(ROOT, "hooks/start.mjs"), ...args], { cwd: ROOT, encoding: "utf8", input: JSON.stringify(input), env: { ...process.env, CLAUDE_PROJECT_DIR: "", ...env } });
  const agyStart = JSON.parse(start(["--antigravity"], { workspacePaths: [dir], cwd: dir }).stdout).injectSteps[0].systemMessage.systemMessage;
  assert.match(agyStart, /^Bieber Forge\.[\s\S]*Login[\s\S]*write the form/);
  assert.equal(start(["--antigravity"], {}).stdout, "");
  assert.match(read("hooks/codex.json").hooks.SessionStart[0].hooks[0].command, /^node "\$\{PLUGIN_ROOT\}\/hooks\/start\.mjs"$/);
});

test("the logo: every manifest names files that exist, square, self-contained and readable on both themes", () => {
  const codex = json(ROOT, ".codex-plugin/plugin.json").interface;
  const named = [json(ROOT, ".claude-plugin/plugin.json").icon, json(ROOT, ".antigravity-plugin/plugin.json").logo, codex.logo, codex.composerIcon];
  assert.doesNotMatch(named[1], /^\.?\/|:/, "Antigravity drops other paths without a word");
  for (const f of [named[0], named[2], named[3]]) assert.match(f, /^\.\/assets\//);
  for (const f of [...named, "assets/template.svg", "assets/signature.svg"]) {
    const data = fs.readFileSync(path.join(ROOT, f));
    if (f.endsWith(".png")) {
      assert.equal(data.toString("latin1", 1, 4), "PNG", f);
      assert.equal(data.readUInt32BE(16), data.readUInt32BE(20), f);
      assert.ok(data.readUInt32BE(16) >= 128 && data.readUInt32BE(16) <= 4096, f);
    } else {
      const [, width, height] = data.toString().match(/ width="(\d+)" height="(\d+)"/);
      assert.ok(width === height && width >= 128, f);
      assert.doesNotMatch(data.toString(), /<script|<image|href=|url\(|<style/, f);
    }
  }
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  assert.ok(contrast(codex.brandColor, "#ffffff") >= 3 && contrast(codex.brandColor, "#212121") >= 2);
  assert.ok(contrast(codex.brandColorDark, "#212121") >= 2);
  const shape = (f, id) => fs.readFileSync(path.join(ROOT, f), "utf8").match(new RegExp(`id="${id}"[^>]* d="([^"]+)"`))[1];
  for (const f of ["assets/template.svg", "assets/signature.svg"]) assert.equal(shape(f, "signature"), shape("assets/logo.svg", "signature"), f);
});
