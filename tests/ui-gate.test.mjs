// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { project, put, ROOT, run } from "./helpers.mjs";

const UI_PATH = path.join(ROOT, "templates", "hooks", "forge-ui.mjs");

test("returns status empty (exit 0) when ui is unconfigured or false", () => {
  const dir = project({ ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared" }), "src/App.tsx": '<div style={{ color: "#ff0000" }} />' });
  const r1 = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(r1.code, 0);
  assert.equal(r1.json().status, "empty");

  put(dir, { ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", ui: false }) });
  const r2 = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(r2.code, 0);
  assert.equal(r2.json().status, "empty");
});

test("flags ui-raw-color outside tokenFiles while ignoring tokenFiles, #anchor, #id selectors, JS private fields, comments, and forge-ui-ignore", () => {
  const dir = project({
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", ui: { tokenFiles: ["src/styles/tokens.css"] } }),
    "src/styles/tokens.css": ":root { --ink: #1e293b; --accent: rgb(14, 165, 233); }\n",
    "src/styles/clean.css": "/* #ff0000 in comment */\n#header { color: var(--ink); }\n.ignored { color: #abcdef; /* forge-ui-ignore */ }\n",
    "src/components/Clean.tsx": 'class Store { #state = 1; get() { return this.#state; } }\nexport const Nav = () => <a href="#top">Top</a>;\n',
  });
  const ok = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(ok.code, 0, ok.out + ok.err);
  assert.equal(ok.json().status, "pass");

  put(dir, {
    "src/styles/bad.css": ".card { background: #ff00aa; border-color: rgba(1, 2, 3, 0.5); }\n",
    "src/components/Bad.tsx": 'export const Bad = () => <div style={{ color: "#123456" }}>Hi</div>;\n',
  });
  const bad = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(bad.code, 2, bad.out + bad.err);
  const viols = bad.json().violations.filter((v) => v.rule === "ui-raw-color");
  assert.ok(viols.some((v) => v.file === "src/styles/bad.css"), JSON.stringify(viols));
  assert.ok(viols.some((v) => v.file === "src/components/Bad.tsx"), JSON.stringify(viols));
});

test("flags ui-ai-slop for Lorem ipsum and purple-indigo Tailwind or CSS gradients", () => {
  const dir = project({
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", ui: { forbidRawColors: false } }),
    "src/Hero.tsx": '<section className="bg-gradient-to-r from-purple-600 to-indigo-600"><p>Lorem ipsum dolor sit amet</p></section>\n',
    "src/hero.css": ".banner { background: linear-gradient(135deg, #6366f1, #7c3aed); }\n",
  });
  const r = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(r.code, 2, r.out + r.err);
  const slop = r.json().violations.filter((v) => v.rule === "ui-ai-slop");
  assert.ok(slop.length >= 3, `expected >= 3 AI-slop violations, got ${JSON.stringify(slop)}`);
});

test("flags ui-a11y for img without alt, clickable div without role/tabIndex, unlabeled dialog, and icon-only button, while passing accessible markup", () => {
  const dir = project({
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", ui: { forbidRawColors: false } }),
    "src/Good.tsx": [
      'export const Good = () => (',
      '  <div>',
      '    <img src="/a.png" alt="Dashboard preview" />',
      '    <div role="button" tabIndex={0} onClick={fn}>Open</div>',
      '    <div role="dialog" aria-labelledby="dlg-title"><h2 id="dlg-title">Confirm</h2></div>',
      '    <button aria-label="Close"><svg><path d="M0 0" /></svg></button>',
      '  </div>',
      ');',
    ].join("\n"),
  });
  const ok = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(ok.code, 0, ok.out + ok.err);

  put(dir, {
    "src/BadA11y.tsx": [
      'export const Bad = () => (',
      '  <div>',
      '    <img src="/a.png" />',
      '    <div onClick={fn}>Click me</div>',
      '    <div role="dialog"><p>No label</p></div>',
      '    <button><svg><path d="M0 0" /></svg></button>',
      '  </div>',
      ');',
    ].join("\n"),
  });
  const bad = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(bad.code, 2, bad.out + bad.err);
  const a11y = bad.json().violations.filter((v) => v.rule === "ui-a11y");
  assert.equal(a11y.length, 4, `expected 4 a11y violations, got ${JSON.stringify(a11y)}`);
});

test("flags ui-reduced-motion when @keyframes lacks prefers-reduced-motion, and passes once covered", () => {
  const dir = project({
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", ui: { forbidRawColors: false } }),
    "src/anim.css": "@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }\n",
  });
  const bad = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(bad.code, 2, bad.out + bad.err);
  assert.ok(bad.json().violations.some((v) => v.rule === "ui-reduced-motion"));

  put(dir, {
    "src/tokens.css": "@media (prefers-reduced-motion: reduce) { * { animation-duration: 0.01ms !important; } }\n",
  });
  const ok = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(ok.code, 0, ok.out + ok.err);
});

test("runs optional ui.command and skips it when --static-only is passed", () => {
  const dir = project({
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", ui: { command: 'node -e "console.error(\'visual diff failed\'); process.exit(1)"' } }),
    "src/App.tsx": "export const App = () => <main>Hello</main>;\n",
  });
  const full = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(full.code, 2, full.out + full.err);
  assert.ok(full.json().violations.some((v) => v.rule === "ui-command-failed"));

  const stat = run(dir, UI_PATH, ["--dir", dir, "--static-only", "--json"]);
  assert.equal(stat.code, 0, stat.out + stat.err);
  assert.equal(stat.json().status, "pass");
});

test("ui-gate review regressions: explicit --dir, JSX arrow functions in a11y, protocol-relative URL & glob strings in comment stripper, multiline CSS gradient, border raw color, default ignores preserved (C4, C8, I7)", () => {
  // C4: explicit --dir overrides CLAUDE_PROJECT_DIR
  const decoy = project({ "a.js": "1\n" });
  const target = project({
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", ui: { ignore: ["src/legacy/**"] } }),
    "src/GoodReact.tsx": [
      'const GLOB = "src/**/*.tsx";',
      'export const Ok = ({ open, close }: any) => (',
      '  <div>',
      '    <img src="//cdn.example.com/hero.png" onError={(e) => e.currentTarget.remove()} alt="Hero" />',
      '    <div onClick={() => open()} role="button" tabIndex={0}>Open</div>',
      '    <div role="dialog" onKeyDown={(e) => close(e)} aria-label="Confirm">Body</div>',
      '  </div>',
      ');',
    ].join("\n"),
    "src/good.css": 'a:hover, #abc { color: var(--ink); content: "Order #1234"; fill: url(#fade); }\n',
    "docs/prototypes/key-screen.html": '<div style="color: #ff0000">Prototype</div>\n',
  });
  const ok = run(decoy, UI_PATH, ["--dir", target, "--json"], { env: { CLAUDE_PROJECT_DIR: decoy } });
  assert.equal(ok.code, 0, `accessible JSX / protocol-relative URL / prototype default-ignore must pass: ${ok.out}`);

  // C8 + I7: unlabeled icon-only button WITH arrow onClick, multiline CSS purple-indigo gradient, and inline border hex must FAIL!
  put(target, {
    "src/BadReact.tsx": [
      'export const Bad = ({ close }: any) => (',
      '  <div style={{ border: "1px solid #ff0000" }}>',
      '    <button onClick={() => close()}><svg><path d="M0 0" /></svg></button>',
      '  </div>',
      ');',
    ].join("\n"),
    "src/bad.css": ".hero {\n  background: linear-gradient(\n    135deg,\n    #6366f1,\n    #7c3aed\n  );\n}\n",
  });
  const bad = run(decoy, UI_PATH, ["--dir", target, "--json"], { env: { CLAUDE_PROJECT_DIR: decoy } });
  assert.equal(bad.code, 2, bad.out);
  const viols = bad.json().violations;
  assert.ok(viols.some((v) => v.rule === "ui-a11y" && v.file === "src/BadReact.tsx"), `icon button with arrow onClick must fail ui-a11y: ${JSON.stringify(viols)}`);
  assert.ok(viols.some((v) => v.rule === "ui-raw-color" && v.file === "src/BadReact.tsx"), `inline border hex must fail ui-raw-color: ${JSON.stringify(viols)}`);
  assert.ok(viols.some((v) => v.rule === "ui-ai-slop" && v.file === "src/bad.css"), `multiline CSS purple-indigo gradient must fail ui-ai-slop: ${JSON.stringify(viols)}`);
});

test("ui-gate double-check regressions: apostrophes in markup text do not break comment stripping, SVG url(#fade) & adjacent href=#feed/title=#1234 do not false-positive, uppercase </BUTTON> caught (I1, I2, M5)", () => {
  const dir = project({
    ".claude/forge.json": JSON.stringify({ version: 1, mode: "shared", ui: {} }),
    "src/Page.html": [
      "<main>",
      "  <h1>User's Dashboard — Don't lose your cart</h1>",
      '  <!-- <img src="/commented-out.png" /> Lorem ipsum -->',
      '  <svg><path fill="url(#fade)" /></svg>',
      '  <a style="display:flex" href="#feed">Feed</a>',
      '  <span style="color: var(--ink)" title="Ticket #1234">Hi</span>',
      "</main>",
    ].join("\n"),
  });
  const ok = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(ok.code, 0, `apostrophe text, SVG url(#fade), and adjacent attrs must pass: ${ok.out}`);

  put(dir, {
    "src/Upper.html": '<BUTTON><svg><path d="M0 0" /></svg></BUTTON>\n',
  });
  const bad = run(dir, UI_PATH, ["--dir", dir, "--json"]);
  assert.equal(bad.code, 2, bad.out);
  assert.ok(bad.json().violations.some((v) => v.rule === "ui-a11y" && v.file === "src/Upper.html"));
});
