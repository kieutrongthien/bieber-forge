// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Opens the pages of a project in the installed Chrome or Edge, on a phone and on a computer screen, for `ui.pages`.
// It measures what the source cannot show, and keeps a screenshot of each page for whoever has to judge the look.
// Used by forge-ui.mjs. Zero dependencies: it talks to the browser over the DevTools protocol.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const SHOTS = ".forge-look";
const WIDTHS = [390, 1280];
// ponytail: a sample, not a crawl. Raise the numbers if a project has more kinds of pages.
const MAX_PAGES = 24;
const PER_SHAPE = 2;
const windows = process.platform === "win32";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HELP = "It must start the site with sample data, print one address per line, and keep running. Use a free port. An address that needs a sign-in is followed by a space and its cookie: http://127.0.0.1:4000/ name=value";

/** The installed browser, or null. FORGE_BROWSER names another one; "none" means that there is none. */
export function findBrowser() {
  const own = process.env.FORGE_BROWSER;
  if (own) return own !== "none" && fs.existsSync(own) ? own : null;
  if (windows) {
    const roots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean);
    return ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe"].flatMap((f) => roots.map((r) => path.join(r, f))).find((f) => fs.existsSync(f)) ?? null;
  }
  if (process.platform === "darwin") {
    return ["Google Chrome", "Microsoft Edge", "Chromium"].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`).find((f) => fs.existsSync(f)) ?? null;
  }
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  return ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"].flatMap((n) => dirs.map((d) => path.join(d, n))).find((f) => fs.existsSync(f)) ?? null;
}

function stopTree(child) {
  if (!child?.pid) return;
  if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  else try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ }
}

/** Starts the project's command and reads the addresses it prints. */
async function startSite(root, command, { seconds, env, children }) {
  const childEnv = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CLAUDE_PROJECT_DIR: root, ...env };
  delete childEnv.NODE_TEST_CONTEXT;
  const child = spawn(command, { cwd: root, shell: true, detached: !windows, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: childEnv });
  children.push(child);
  let out = "", err = "", ended = false, last = Date.now();
  child.stdout.on("data", (c) => { out += c; last = Date.now(); });
  child.stderr.on("data", (c) => { err = (err + c).slice(-800); });
  child.on("error", (e) => { err += e.message; ended = true; });
  child.on("exit", () => { ended = true; });
  const starts = () => out.split(/\r?\n/).map((l) => l.match(/^\s*(https?:\/\/\S+)(?:\s+(\S.*?))?\s*$/)).filter(Boolean).map((m) => ({ url: m[1], cookie: m[2] ?? "" }));
  const until = Date.now() + seconds * 1000;
  // Ready when it printed an address and then nothing for half a second.
  while (!ended && Date.now() < until && !(starts().length && Date.now() - last > 500)) await sleep(50);
  const found = starts();
  if (ended || !found.length) return { problem: `ui.pages \`${command}\` ${ended ? "ended" : `printed no address in ${seconds} s`}. ${HELP}${err.trim() ? `\n${err.trim()}` : ""}` };
  const foreign = found.find((s) => { try { return !/^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(new URL(s.url).hostname); } catch { return true; } });
  if (foreign) return { problem: `ui.pages may print only addresses on this machine, not ${foreign.url}` };
  return { starts: found };
}

/** Starts the browser and returns `send(method, params)` for its first tab. */
async function startBrowser(bin, profile, children, onEvent) {
  const child = spawn(bin, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars", "about:blank"], { stdio: "ignore", detached: !windows, windowsHide: true });
  children.push(child);
  let ended = false;
  child.on("error", () => { ended = true; });
  const portFile = path.join(profile, "DevToolsActivePort");
  let tab = null;
  for (const until = Date.now() + 20000; !tab && !ended && Date.now() < until; await sleep(100)) {
    try {
      const port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0]);
      if (port) tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
    } catch { /* not ready */ }
  }
  if (!tab) return null;
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error("the browser closed the connection")); });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m.result ?? { error: m.error }); waiting.delete(m.id); } else onEvent(m);
  };
  ws.onclose = () => { for (const done of waiting.values()) done({ error: { message: "the browser stopped" } }); waiting.clear(); };
  return { send: (method, params = {}) => new Promise((resolve) => { waiting.set(++id, resolve); ws.send(JSON.stringify({ id, method, params })); }), close: () => ws.close() };
}

/** Runs inside the page. Returns what is wrong there, and where its links go. */
function measure() {
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const problems = [];
  const root = document.documentElement;
  if (root.scrollWidth - root.clientWidth > 1) {
    const wide = [...document.body.querySelectorAll("*")].find((e) => seen(e) && e.getBoundingClientRect().right > root.clientWidth + 1);
    problems.push(`is ${root.scrollWidth - root.clientWidth} px wider than the screen${wide ? `, from <${wide.tagName.toLowerCase()}> "${wide.textContent.trim().replace(/\s+/g, " ").slice(0, 40)}"` : ""}`);
  }
  // A word that is broken every one or two letters stands vertically.
  const squeezed = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walk.nextNode()) {
    const node = walk.currentNode, parent = node.parentElement;
    if (!parent || /^(SCRIPT|STYLE|NOSCRIPT|OPTION|TEXTAREA)$/.test(parent.tagName) || !seen(parent) || getComputedStyle(parent).writingMode !== "horizontal-tb") continue;
    for (const m of node.data.matchAll(/[\p{L}\p{N}]\S{2,}/gu)) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
      if (lines >= 3 && m[0].length / lines <= 2.5) squeezed.add(m[0].slice(0, 30));
    }
  }
  if (squeezed.size) problems.push(`breaks words into single letters: ${[...squeezed].slice(0, 3).map((w) => `"${w}"`).join(", ")}`);
  const box = [...document.querySelectorAll("input[type=checkbox], input[type=radio]")].filter(seen).map((e) => e.getBoundingClientRect()).find((r) => Math.min(r.width, r.height) > 32);
  if (box) problems.push(`shows a checkbox or radio button of ${Math.round(box.width)} x ${Math.round(box.height)} px`);
  const links = [...document.links].filter((a) => a.origin === location.origin && !a.hasAttribute("download") && !/log-?out|sign-?out|delete|remove/i.test(a.pathname)).map((a) => a.href.split("#")[0]);
  return { href: location.href.split("#")[0], problems, links };
}

const shape = (url) => { const u = new URL(url); return `${u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|\d+/gi, "#")}?${[...u.searchParams.keys()].sort()}`; };
const slug = (url) => { const u = new URL(url); return (decodeURIComponent(u.pathname + u.search).replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "home").slice(0, 60); };

/** An own folder with its own .gitignore, so that no project has to know about it. */
function emptyShots(root) {
  const dir = path.join(root, SHOTS);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (f.endsWith(".png")) fs.rmSync(path.join(dir, f), { force: true });
  fs.writeFileSync(path.join(dir, ".gitignore"), "*\n");
  return dir;
}

/**
 * Opens the printed addresses and the pages they link to.
 * @returns `{ opened, shots, problems, warning }`: pages opened, screenshot files, one text per fault, and why nothing was opened
 */
export async function openPages(root, { command, seconds = 60, env = {} }) {
  const none = { opened: 0, shots: [], problems: [], warning: null };
  const bin = findBrowser();
  if (!bin) return { ...none, warning: "No Chrome, Chromium or Edge was found, so no page was opened (ui.pages). Look at the pages yourself, or name the browser in FORGE_BROWSER." };
  const children = [];
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "forge-pages-"));
  const stopAll = () => { for (const c of children) stopTree(c); };
  const onSig = () => { stopAll(); process.exit(1); };
  process.on("SIGINT", onSig);
  process.on("SIGTERM", onSig);
  let browser = null;
  try {
    const site = await startSite(root, command, { seconds, env, children });
    if (site.problem) return { ...none, problems: [site.problem] };

    let page = null;
    browser = await startBrowser(bin, profile, children, ({ method, params }) => {
      if (!page) return;
      if (method === "Page.loadEventFired") page.loaded = true;
      if (method === "Network.responseReceived" && params.type === "Document") page.statuses.set(params.frameId, params.response.status);
      if (method === "Runtime.exceptionThrown") page.errors.push((params.exceptionDetails.exception?.description ?? params.exceptionDetails.text).split("\n")[0]);
    });
    if (!browser) return { ...none, warning: `${path.basename(bin)} did not start, so no page was opened (ui.pages). Look at the pages yourself.` };
    const { send } = browser;
    for (const d of ["Page", "Network", "Runtime"]) await send(`${d}.enable`);
    await send("Browser.setDownloadBehavior", { behavior: "deny" });

    const dir = emptyShots(root);
    const result = { opened: 0, shots: [], problems: [], warning: null };
    for (const [n, start] of site.starts.entries()) {
      await send("Network.clearBrowserCookies");
      for (const [, name, value] of start.cookie.matchAll(/([^=;\s]+)=([^;]*)/g)) await send("Network.setCookie", { name, value: value.trim(), url: start.url });
      const queue = [start.url], known = new Set(queue), shapes = new Map(), done = new Set();
      while (queue.length && result.opened < MAX_PAGES) {
        const url = queue.shift();
        let counted = false;
        for (const width of WIDTHS) {
          const at = `${new URL(url).pathname}${new URL(url).search} at ${width} px`;
          await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 600 });
          page = { statuses: new Map(), loaded: false, errors: [] };
          const nav = await Promise.race([send("Page.navigate", { url }), sleep(15000).then(() => ({ errorText: "no answer in 15 s" }))]);
          if (nav.errorText === "net::ERR_ABORTED") break; // a file to download, not a page
          if (nav.errorText || nav.error) { result.problems.push(`${at}: ${nav.errorText ?? nav.error.message}`); break; }
          for (const until = Date.now() + 10000; !page.loaded && Date.now() < until;) await sleep(20);
          await sleep(120);
          const got = (await send("Runtime.evaluate", { expression: `(${measure})()`, returnByValue: true })).result?.value;
          if (!got) { result.problems.push(`${at}: could not be measured`); break; }
          if (width === WIDTHS[0] && done.has(got.href)) break; // redirected to a page that was opened already
          done.add(got.href);
          if (!counted) { counted = true; result.opened++; }
          // The answer often arrives before the browser names the frame that asked, so it is looked up here.
          const status = page.statuses.get(nav.frameId) ?? 0;
          if (status >= 400) result.problems.push(`${at} answers ${status}`);
          for (const e of new Set(page.errors)) result.problems.push(`${at} has a script error: ${e}`);
          for (const p of got.problems) result.problems.push(`${at} ${p}`);
          const { cssContentSize } = await send("Page.getLayoutMetrics");
          const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(Math.max(cssContentSize?.height ?? 844, 844), 2400), scale: 1 } });
          if (shot.data) {
            const file = `${n ? `${n + 1}-` : ""}${slug(url)}-${width}.png`;
            fs.writeFileSync(path.join(dir, file), Buffer.from(shot.data, "base64"));
            result.shots.push(`${SHOTS}/${file}`);
          }
          if (status >= 400) break; // an error page needs no second look, and its links lead nowhere useful
          for (const link of got.links) {
            const s = shape(link);
            if (known.has(link) || (shapes.get(s) ?? 0) >= PER_SHAPE) continue;
            known.add(link);
            shapes.set(s, (shapes.get(s) ?? 0) + 1);
            queue.push(link);
          }
        }
      }
    }
    return result;
  } catch (e) {
    return { ...none, warning: `The browser failed (${e.message}), so the pages were not checked (ui.pages). Look at them yourself.` };
  } finally {
    process.off("SIGINT", onSig);
    process.off("SIGTERM", onSig);
    try { browser?.close(); } catch { /* closed */ }
    stopAll();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* best effort */ }
  }
}
