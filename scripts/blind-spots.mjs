// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// What a Relay scene has not proven yet, found by a machine. An agent checks what it already thought of. These two
// lists hold what it did not think of: sentences without a case, and code that no case has run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RULES = /^(README|AGENTS|CLAUDE|ARCHITECTURE|DESIGN)\.md$|^\.claude\/(project-brief|work\/[^/]+)\.md$|^docs?\/([^/]+\/)?[^/]+\.(md|txt|rst)$/i;
const NOT_RULES = /change-?log|licen[cs]e|contributing|code_of_conduct|security\.md/i;
const STOP = new Set("about after again all also and any are because been before being both but can cannot could did does done down each for from get gets got had has have here how into its just like make more most must not now off only our out over own per same she should some such than that the their them then there these they this those too under until use used uses very was well were what when where which who will with would you your today please decide myself yourself open points finish questions answer cannot".split(" "));

/** Content words, cut to a stem that is good enough to compare sentences. Names such as leavesAt count as two words. */
export const stems = (text) => new Set((text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().match(/\p{L}{3,}|\d{2,}/gu) ?? []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(ings?|ed|es|s|e)$/u, "").slice(0, 7)));

const flat = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Sentences of prose. Code blocks, headings and tables of commands are not rules. */
export function sentences(text) {
  const prose = text.replace(/```[\s\S]*?```/g, "\n\n").replace(/^#+ .*$/gm, "\n").replace(/^\s*[-*+] |^\s*\d+[.)] /gm, "\n\n").replace(/^\|(.*)\|\s*$/gm, (_, row) => (/^[\s|:-]+$/.test(row) ? "" : `\n\n${row}\n\n`));
  return prose.split(/\n\s*\n/).flatMap((p) => p.replace(/\s+/g, " ").trim().split(/(?<=[.!?;])\s+(?=[\p{Lu}\d"'`*(])/u)).map((s) => s.replace(/\*\*|__/g, "").trim()).filter((s) => flat(s).split(" ").length >= 4 && !/^(`|run (the|`)|install\b|usage\b)/i.test(s));
}

/** Is this sentence quoted, or mostly quoted, by one of the cases? */
function quoted(sentence, quotes) {
  const whole = flat(sentence), words = stems(sentence);
  return quotes.some((q) => {
    const part = flat(q);
    if (part.length >= 10 && (whole.includes(part) || part.includes(whole))) return true;
    const own = stems(q);
    return words.size > 0 && [...words].filter((w) => own.has(w)).length / words.size >= 0.6;
  });
}

/** Sentences of the request and of the project's documents that no case quotes. The nearest to the change come first. */
export function unproven({ request, documents, quotes, change }) {
  const near = new Set([...stems(request), ...stems(change)]);
  const asked = sentences(request).filter((s) => !/cannot answer|can.t answer|decide open|ask me|without asking/i.test(s) && !quoted(s, quotes)).map((text) => ({ from: "the request", text }));
  const rules = documents.flatMap(({ file, text }) => sentences(text).map((s) => ({ from: file, text: s, near: [...stems(s)].filter((w) => near.has(w)).length })))
    .filter((s) => s.near >= 2 && !quoted(s.text, quotes)).sort((a, b) => b.near - a.near).slice(0, 10);
  return [...asked, ...rules];
}

export const documentsOf = (top, files) => files.filter((f) => RULES.test(f) && !NOT_RULES.test(f)).slice(0, 12).flatMap((file) => { try { const text = fs.readFileSync(path.join(top, file), "utf8"); return text.length > 60000 ? [] : [{ file, text }]; } catch { return []; } });

const JS = /\.[cm]?[jt]sx?$/;

/** Functions that Node.js loaded from the project, with whether they ran. `folder` is what NODE_V8_COVERAGE wrote. */
export function reachedByNode(folder, cwd) {
  const found = new Map();
  for (const f of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
    let report;
    try { report = JSON.parse(fs.readFileSync(path.join(folder, f), "utf8")); } catch { continue; }
    for (const { url, functions } of report.result ?? []) {
      if (!url.startsWith("file:")) continue;
      const file = path.relative(cwd, fs.realpathSync.native(fileURLToPath(url))).split(path.sep).join("/");
      if (file.startsWith("..") || /(^|\/)node_modules\//.test(file)) continue;
      const own = found.get(file) ?? new Map();
      for (const { functionName, ranges } of functions) if (functionName) own.set(functionName, (own.get(functionName) ?? false) || ranges[0].count > 0);
      found.set(file, own);
    }
  }
  return found;
}

/** Runs a scene in Python and writes which functions of the project ran. */
export const PYTHON = `import ast, json, os, runpy, sys, threading
scene, out = sys.argv[1], sys.argv[2]
sys.argv = sys.argv[1:2] + sys.argv[3:]
home = os.path.realpath(os.getcwd())
ran = set()
def look(frame, event, arg):
    if event == "call":
        ran.add((frame.f_code.co_filename, frame.f_code.co_firstlineno))
def save():
    result = {}
    for name in {getattr(m, "__file__", None) for m in list(sys.modules.values())}:
        if not name or not name.endswith(".py"): continue
        real = os.path.realpath(name)
        if not real.startswith(home + os.sep) or os.sep + "site-packages" + os.sep in real: continue
        try: tree = ast.parse(open(real, encoding="utf-8").read())
        except (OSError, SyntaxError): continue
        lines = {line for file, line in ran if os.path.realpath(file) == real}
        own = result.setdefault(os.path.relpath(real, home).replace(os.sep, "/"), {})
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                start = min([node.lineno] + [d.lineno for d in node.decorator_list])
                own[node.name] = own.get(node.name, False) or any(start <= l <= node.lineno for l in lines)
    with open(out, "w", encoding="utf-8") as f: json.dump(result, f)
sys.path.insert(0, os.path.dirname(os.path.abspath(scene)))
sys.setprofile(look); threading.setprofile(look)
try: runpy.run_path(scene, run_name="__main__")
finally:
    sys.setprofile(None)
    save()
`;

export function reachedByPython(file) {
  try { return new Map(Object.entries(JSON.parse(fs.readFileSync(file, "utf8"))).map(([f, own]) => [f, new Map(Object.entries(own))])); } catch { return new Map(); }
}

const TEST = /(^|\/)(tests?|specs?|__tests__|e2e)\/|[._-](test|spec)s?\.[^/]+$|(^|\/)test_[^/]+\.py$/;

/** Code files that import one of `changed`, by their text. */
export function usersOf(cwd, files, changed) {
  const names = changed.map((f) => { const parts = f.split("/"), base = parts.at(-1).replace(/\.[^.]+$/, ""); return /^(index|main|mod|__init__)$/.test(base) ? parts.at(-2) : base; }).filter((n) => n?.length > 1);
  if (!names.length) return [];
  const n = `(?:${names.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`;
  const uses = new RegExp(`(?:from|import|require|include|use)\\b[^\\n;]*(?:['"/.\\s])${n}(?:\\.[a-z]+)?(?:['"\\s;,)]|$)|^\\s*from\\s+[\\w.]+\\s+import\\s[^\\n]*\\b${n}\\b`, "m");
  return files.filter((f) => !changed.includes(f) && !TEST.test(f) && (JS.test(f) || f.endsWith(".py"))).filter((f) => { try { return uses.test(fs.readFileSync(path.join(cwd, f), "utf8")); } catch { return false; } });
}

/** Functions near the change that no case has run: in the changed files, in the files that import them, in all others that were loaded. */
export function unreached({ reached, changed, users }) {
  const out = [];
  for (const file of new Set([...changed, ...users, ...reached.keys()])) {
    if (TEST.test(file)) continue;
    const own = reached.get(file);
    if (!own) { if (JS.test(file) || file.endsWith(".py")) out.push({ file, functions: null }); continue; }
    const missed = [...own].filter(([, ran]) => !ran).map(([name]) => name);
    if (missed.length) out.push({ file, functions: missed.slice(0, 12) });
  }
  return out.slice(0, 12);
}
