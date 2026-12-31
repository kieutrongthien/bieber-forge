// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// `ui.pages`: the gate that opens the real pages. A medium project passed every gate with item codes that stood
// vertically on a phone and a checkbox as large as a button, because no gate had opened a page.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runFactoryLoop } from "../scripts/factory-loop.mjs";
import { findBrowser } from "../templates/hooks/forge-pages.mjs";
import { apply, commit, git, project, put, ROOT, run, script } from "./helpers.mjs";

const UI = path.join(ROOT, "templates/hooks/forge-ui.mjs");
const skip = findBrowser() ? false : "no Chrome, Chromium or Edge on this machine";
const page = (body, head = "") => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,">${head}</head><body>${body}</body></html>`;

/** The script a project writes: starts its site with sample data on a free port and prints the addresses. */
const site = (pages, lines = "http://127.0.0.1:PORT/") => `
import http from "node:http";
const pages = ${JSON.stringify(pages)};
const server = http.createServer((req, res) => {
  const hit = pages[req.url];
  if (req.url === "/secret" && !/sid=1/.test(req.headers.cookie ?? "")) { res.writeHead(302, { location: "/" }); return res.end(); }
  if (req.url === "/file.csv") { res.writeHead(200, { "content-type": "text/csv", "content-disposition": "attachment" }); return res.end("a,b"); }
  res.writeHead(hit ? 200 : 500, { "content-type": "text/html; charset=utf-8" });
  res.end(hit ?? "<p>broken</p>");
});
server.listen(0, "127.0.0.1", () => console.log(${JSON.stringify(lines)}.replaceAll("PORT", server.address().port)));
`;

function app(files, ui = { pages: "node pages.mjs" }) {
  const dir = project(files);
  put(dir, { ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", ui }) });
  commit(dir);
  return dir;
}
const gate = (dir, ...args) => { const r = run(dir, UI, ["--dir", dir, "--json", ...args]); return { ...r, data: JSON.parse(r.out) }; };

test("pages: finds what only a rendered page shows, on linked pages too", { skip }, () => {
  const dir = app({ "pages.mjs": site({
    "/": page('<a href="/tag">t</a> <a href="/box">b</a> <a href="/wide">w</a> <a href="/gone">g</a> <a href="/script">s</a> <a href="/file.csv">f</a>'),
    "/tag": page('<div style="display:flex;width:300px"><span style="overflow-wrap:anywhere;min-width:0">LT-02</span><button style="flex:none;width:292px">Return</button></div>'),
    "/box": page('<label><input type="checkbox" style="width:44px;height:44px"> No due date</label>'),
    "/wide": page('<div style="width:700px">Wide table</div>'),
    "/script": page("<p>x</p>", "<script>missing()</script>"),
  }) });
  const { code, data } = gate(dir);
  assert.equal(code, 2, JSON.stringify(data));
  const said = data.violations.map((v) => { assert.equal(v.rule, "ui-page"); return v.message; });
  const one = (re) => assert.equal(said.filter((m) => re.test(m)).length, 1, `${re}\n${said.join("\n")}`);
  one(/\/tag at 390 px.*"LT-02"/);
  one(/\/box at 390 px.*44/);
  one(/\/wide at 390 px.*wider than the screen/);
  one(/\/gone at 390 px.*500/);
  one(/\/script at 390 px.*missing is not defined/);
  assert.ok(!said.some((m) => /\/wide at 1280|file\.csv/.test(m)), said.join("\n"));
  assert.equal(git(dir, "status", "--porcelain"), "", "the screenshots do not show up in git");
  assert.ok(data.pages.shots.length >= 8);
  for (const f of data.pages.shots) assert.equal(fs.readFileSync(path.join(dir, f)).toString("latin1", 1, 4), "PNG");
});

test("pages: good pages pass, a cookie signs in, long lists are sampled", { skip }, () => {
  const items = Array.from({ length: 30 }, (_, i) => `/items/${i + 1}`);
  const dir = app({ "pages.mjs": site({
    "/": page(`<p>A normal sentence, with aVeryLongIdentifierThatWrapsOnceMaybe and <input type="checkbox" aria-label="x">.</p>${items.map((p) => `<a href="${p}">${p}</a> `).join("")}`),
    "/secret": page("<h1>Manager</h1>"),
    ...Object.fromEntries(items.map((p) => [p, page(p)])),
  }, "http://127.0.0.1:PORT/\nhttp://127.0.0.1:PORT/secret sid=1") });
  const { code, data } = gate(dir);
  assert.equal(code, 0, JSON.stringify(data));
  assert.ok(data.pages.shots.some((f) => /secret/.test(f)), "the page behind the sign-in was opened");
  assert.ok(data.pages.opened <= 8, `${data.pages.opened} pages`);
  const plain = run(dir, UI, ["--dir", dir]);
  assert.match(plain.out, /\.forge-look/, "a session is told where the screenshots are");
});

test("pages: never skips in silence", () => {
  const good = app({ "pages.mjs": site({ "/": page("ok") }) });
  const blind = run(good, UI, ["--dir", good, "--json"], { env: { FORGE_BROWSER: "none" } });
  assert.equal(blind.code, 0, blind.err);
  assert.match(JSON.parse(blind.out).warnings[0], /No Chrome, Chromium or Edge/);
  assert.match(run(good, UI, ["--dir", good], { env: { FORGE_BROWSER: "none" } }).out, /No Chrome, Chromium or Edge/);
  if (skip) return;
  const missing = gate(app({ "x.txt": "" }));
  assert.equal(missing.code, 2);
  assert.match(missing.data.violations[0].message, /node pages\.mjs.*sample data.*one address per line/s);
  const outside = gate(app({ "pages.mjs": 'console.log("https://example.com/"); setInterval(() => {}, 1000);' }));
  assert.match(outside.data.violations[0].message, /only addresses on this machine/);
  assert.equal(gate(app({ "x.txt": "" }), "--static-only").code, 0, "--static-only opens nothing");
});

test("pages: apply.mjs writes the ui rules, installs the file, and both validators know the key", () => {
  const dir = project({ "ui.json": '{ "pages": "node scripts/pages.mjs" }' });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--ui", "ui.json");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, ".claude/forge.json"), "utf8")).ui, { pages: "node scripts/pages.mjs" });
  assert.ok(fs.existsSync(path.join(dir, ".claude/hooks/forge-pages.mjs")));
  put(dir, { ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", ui: { pages: 5 } }) });
  assert.match(gate(dir).data.error, /ui\.pages must be a non-empty string/);
  assert.match(run(dir, script("audit.mjs"), ["."]).out, /ui\.pages must be a non-empty string/);
});

test("pages: the loop opens them for each slice, and tells the worker, the reviewer and the owner", { skip }, async () => {
  const map = "# Roadmap\nStatus: approved 2026-12-30\n## Milestones\n### M1 — Core\n| Slice | Goal | Requirements | Risk | Status | Depends | Paths | PO Demo Criteria |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| S1.1 | Tag | REQ-01 | large | todo | - | pages.mjs | Look |\n";
  const dir = project({ "docs/roadmap.md": map, "docs/project-brief.md": "# Brief\n\n- **REQ-01** Tag\n", "ui.json": '{ "pages": "node pages.mjs" }' });
  apply(dir, "--mode", "shared", "--check", "node -e 0", "--holdout", "off", "--ui", "ui.json");
  commit(dir);
  const prompts = [], proofs = [];
  const bad = page('<label><input type="checkbox" style="width:44px;height:44px"> x</label>');
  const res = await runFactoryLoop({ dir, milestone: "M1", maxRetries: 1, parallel: 2, contextMap: false, runner: {
    name: "claude",
    runSlice: ({ dir: d, prompt }) => { prompts.push(prompt); put(d, { "pages.mjs": site({ "/": prompts.length === 1 ? bad : page("ok") }) }); return { runtime: "claude", usd: 0.1, seconds: 1, text: "FORGE-NOTE: none", error: null }; },
    runReviewer: ({ proof }) => { proofs.push(proof); return { ready: true, findings: "", summary: "Fine.", usd: 0.1, seconds: 1, error: null }; },
  } });
  assert.equal(res.outcome, "milestone_demo", JSON.stringify(res));
  assert.match(prompts[0], /node \.claude\/hooks\/forge-ui\.mjs/);
  assert.match(prompts[1], /44/, "the fault goes back to the worker that made it");
  assert.match(proofs[0], /\.forge-look/);
  assert.match(fs.readFileSync(res.demoBundle, "utf8"), /opened in a browser[^\n]*S1\.1/);
});
