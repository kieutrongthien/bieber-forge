// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Deterministic PreToolUse security guard: blocks hardcoded secret writes, reading env files, sensitive-path
// exfiltration, and remote pipe-to-shell commands before execution (exit code 2).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { git, matcher, projectRoot, readConfig, readInput } from "./forge-common.mjs";

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };

const PLACEHOLDER_RE = /(?:EXAMPLE|YOUR_[A-Z0-9_]*|PLACEHOLDER|REDACTED|DUMMY|FAKE|<[^>\s]{2,}>|(.)\1{7,})/i;
const IGNORE_MARKER = "forge-guard-ignore";

const SECRET_RULES = [
  { name: "Anthropic API key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { name: "OpenAI API key", re: /\bsk-(?:(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}|[A-Za-z0-9]{20,})\b/g },
  { name: "AWS access key ID", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: "GitHub personal/OAuth token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { name: "GitHub fine-grained PAT", re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: "Slack token", re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g },
  { name: "Stripe live secret key", re: /\bsk_live_[0-9A-Za-z]{16,}\b/g },
  { name: "private key block", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY-----/g },
];

// Sensitive credential files (explicitly excluding .env.example / .env.sample / .env.template).
const SENSITIVE_PATH_RE = /(?:^|[\s"'`<=~/$\\@])(?:\.env(?!\.(?:example|sample|template)\b)(?:\.[A-Za-z0-9_.-]+)?|\.ssh(?:[\\/]|(?=$|[\s"'`;:|&]))|id_(?:rsa|ed25519|ecdsa|dsa)\b|\.aws[\\/]credentials\b|\.kube[\\/]config\b|\.npmrc\b|\.pypirc\b|\.netrc\b)/i;
const EXFIL_PRIMITIVE_RE = /\b(?:curl|wget|nc|ncat|netcat|scp|sftp|rsync|ftp|Invoke-WebRequest|Invoke-RestMethod|iwr|irm|Start-BitsTransfer|nslookup|dig)\b|\/dev\/(?:tcp|udp)\/|\b(?:Net\.WebClient|HttpClient|DownloadString|UploadFile)\b|\b(?:python3?|node)\b[^\n;]*(?:\s(?:-[a-zA-Z]*[cep]|--eval)\b|\s<<)|\bbase64\b[^\n]*\|/i;

const POSIX_FETCH_RE = /\b(?:curl|wget)\b/i;
const POSIX_EXEC_STAGE_RE = /^\s*(?:sudo\s+)?(?:env\s+)?(?:[\w/\\.-]*[\\/])?(?:sh|bash|zsh|dash|pwsh|powershell|node|python3?)\b/i;
const PS_FETCH_RE = /\b(?:Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b/i;
const PS_EXEC_STAGE_RE = /^\s*(?:iex|Invoke-Expression)\b/i;
const INLINE_REMOTE_EXEC_RE = /\b(?:sh|bash|zsh|dash|pwsh|powershell|eval)\b[^\n;|&]*(?:<\s*\(|"\$\(|\$\()\s*(?:curl|wget)\b|\b(?:iex|Invoke-Expression)\s*\(\s*(?:[^\n)]*\b)?(?:Invoke-WebRequest|Invoke-RestMethod|iwr|irm|New-Object\s+Net\.WebClient)\b/i;

/** Linear O(N) pipeline detector — zero ReDoS, never false-positives across `||` or `&&`. */
function hasRemotePipe(command) {
  const segments = command.split(/\r?\n|;|&&|\|\|/);
  for (const seg of segments) {
    if (!seg.trim()) continue;
    if (INLINE_REMOTE_EXEC_RE.test(seg)) return true;
    const stages = seg.split("|");
    if (stages.length < 2) continue;
    let sawPosixFetch = false;
    let sawPsFetch = false;
    for (const stage of stages) {
      if (sawPosixFetch && POSIX_EXEC_STAGE_RE.test(stage)) return true;
      if (sawPsFetch && PS_EXEC_STAGE_RE.test(stage)) return true;
      if (POSIX_FETCH_RE.test(stage)) sawPosixFetch = true;
      if (PS_FETCH_RE.test(stage)) sawPsFetch = true;
    }
  }
  return false;
}

/** The kind of secret in a text, or null. Never the secret itself. */
export function findSecretKind(text, { allowIgnore = true } = {}) {
  if (!text) return null;
  for (const line of String(text).split(/\r?\n/)) {
    if (!line || (allowIgnore && line.includes(IGNORE_MARKER))) continue;
    for (const rule of SECRET_RULES) {
      rule.re.lastIndex = 0;
      for (const m of line.matchAll(rule.re)) {
        if (PLACEHOLDER_RE.test(m[0])) continue;
        return rule.name;
      }
    }
  }
  return null;
}

// --- env files ---
// A hook and not a deny rule such as Read(**/.env): with one, Claude Code refuses "cd src; cat a.js", because it cannot tell
// which file is meant. This finds the usual ways to read a file. It does not stop somebody who sets out to get around it.

const ENV_NAME = /^\.env(\..+)?$/i;
const ENV_EXAMPLE = /\.(example|sample|template|dist|defaults?)$/i;
const ENV_ALWAYS = /^\.env(\.local|\..+\.local|\.production)?$/i;
const GREPS = new Set(["grep", "egrep", "fgrep", "zgrep", "rg", "ag", "ack", "select-string", "sls"]);
const READERS = new Set([...GREPS, "cat", "tac", "head", "tail", "less", "more", "bat", "batcat", "nl", "od", "xxd", "hexdump", "strings", "base64", "cut", "sort", "uniq", "awk", "gawk", "mawk", "sed", "perl", "paste", "column", "fold", "diff", "get-content", "gc"]);
const WRAPPERS = new Set(["sudo", "env", "command", "builtin", "exec", "time", "timeout", "nohup", "nice", "stdbuf", "xargs", "{", "!", "if", "then", "else", "elif", "while", "until", "do"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "pwsh", "powershell"]);

/** Does this path name an env file with real values? One that is in git on purpose, such as .env.test, does not count. */
export function isEnvFile(file, base = process.cwd()) {
  const name = String(file).replace(/\\/g, "/").split("/").pop();
  if (!/^\.env/i.test(name)) return false;
  if (/[*?[]/.test(name)) return !/^\.env\.(ex|sam|tem|dis|def)/i.test(name);
  if (!ENV_NAME.test(name) || ENV_EXAMPLE.test(name)) return false;
  if (ENV_ALWAYS.test(name)) return true;
  const full = path.resolve(base, String(file));
  return git(path.dirname(full), ["ls-files", "--error-unmatch", "--", path.basename(full)]) === null;
}

/** The text inside heredocs is data, for example a README that mentions a command. */
function withoutHeredocs(text) {
  if (!text.includes("<<")) return text;
  const lines = text.split(/\r?\n/);
  const kept = [];
  for (let i = 0; i < lines.length; i++) {
    kept.push(lines[i]);
    const end = lines[i].match(/(?<!<)<<-?\s*(['"]?)([\w.-]+)\1/)?.[2];
    if (!end) continue;
    const at = lines.findIndex((l, n) => n > i && l.trim() === end);
    if (at < 0) return [...kept, ...lines.slice(i + 1)].join("\n");
    i = at;
  }
  return kept.join("\n");
}

/** The simple commands in a shell text, each a list of words. Quotes, pipes and nested commands are taken apart. */
function shellCommands(text, powershell) {
  const done = [];
  const outer = [];
  let words = [], word = null, kind = "arg", quote = null;
  const endWord = () => { if (word !== null) { words.push({ text: word, kind }); word = null; kind = "arg"; } };
  const endCommand = () => { endWord(); kind = "arg"; if (words.length) done.push(words); words = []; };
  const open = (close) => { outer.push({ words, word: word ?? "", kind, quote, close }); words = []; word = null; kind = "arg"; quote = null; };
  const close = () => { endCommand(); ({ words, word, kind, quote } = outer.pop()); };
  const escape = powershell ? "`" : "\\";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote === "'") { if (c === "'") quote = null; else word += c; continue; }
    if (c === escape) { i++; if (i < text.length && text[i] !== "\n") word = (word ?? "") + text[i]; continue; }
    if (c === "$" && text[i + 1] === "(") { i++; open(")"); continue; }
    if (c === "`") { if (outer.at(-1)?.close === "`" && !quote) close(); else open("`"); continue; }
    if (quote) { if (c === quote) quote = null; else word += c; continue; }
    if (c === "'" || c === '"') { quote = c; word ??= ""; continue; }
    if (c === "#" && word === null) { while (i + 1 < text.length && text[i + 1] !== "\n") i++; continue; }
    if (c === "(") { open(")"); continue; }
    if (c === ")") { if (outer.at(-1)?.close === ")") close(); else endCommand(); continue; }
    if (c === "<" || c === ">") {
      endWord();
      if (c === "<" && text[i + 1] === "(") continue; // <(command): the bracket opens it
      kind = c === "<" && text[i + 1] !== "<" ? "in" : "skip";
      while (text[i + 1] === "<" || text[i + 1] === ">" || text[i + 1] === "&") i++;
      continue;
    }
    if (c === "\n" || c === ";" || c === "|" || c === "&") { endCommand(); continue; }
    if (/\s/.test(c)) { endWord(); continue; }
    word = (word ?? "") + c;
  }
  while (outer.length) close();
  endCommand();
  return done;
}

/** The env file that a command would show, or null. */
export function envRead(text, base, powershell = false, depth = 0) {
  let dir = base;
  for (const words of shellCommands(withoutHeredocs(text), powershell)) {
    const fromFile = words.find((w) => w.kind === "in" && isEnvFile(w.text, dir));
    if (fromFile) return fromFile.text;
    const args = words.filter((w) => w.kind === "arg").map((w) => w.text);
    const nameOf = (w) => w.replace(/\\/g, "/").split("/").pop().replace(/\.exe$/i, "").toLowerCase();
    let at = args.findIndex((w) => !/^\w+=/.test(w));
    if (at < 0) continue;
    if (WRAPPERS.has(nameOf(args[at]))) at = args.findIndex((w, i) => i > at && (READERS.has(nameOf(w)) || SHELLS.has(nameOf(w))));
    if (at < 0) continue;
    const name = nameOf(args[at]);
    const rest = args.slice(at + 1);
    if (name === "cd" || name === "pushd" || name === "set-location") { const to = rest.find((w) => !w.startsWith("-")); if (to) dir = path.resolve(dir, to); continue; }
    if (depth < 3 && (name === "eval" || SHELLS.has(name))) {
      const flag = rest.findIndex((w) => /^-(?:[a-z]*c|command)$/i.test(w));
      const inner = name === "eval" ? rest.join(" ") : flag >= 0 ? rest[flag + 1] : null;
      const found = inner ? envRead(inner, dir, name === "pwsh" || name === "powershell", depth + 1) : null;
      if (found) return found;
      continue;
    }
    if (name === "find" && rest.some((w, i) => /^-exec(dir)?$/.test(w) && READERS.has(nameOf(rest[i + 1] ?? "")))) {
      const found = rest.find((w) => isEnvFile(w, dir));
      if (found) return found;
    }
    if (!READERS.has(name) && !(powershell && name === "type")) continue;
    let files = rest.filter((w) => !w.startsWith("-"));
    if (GREPS.has(name)) {
      // Only whether a key is there, or how often: no value is shown.
      if (rest.some((w) => /^(?:--quiet|--silent|--count|--files-with-matches|-quiet)$/i.test(w) || /^-(?![A-Za-z]*[ef])[A-Za-z]*[qlcL][A-Za-z]*$/.test(w) && !powershell)) continue;
      const pattern = rest.some((w) => /^(?:-[A-Za-z]*[ef]|--regexp(=.*)?|--file(=.*)?|-pattern)$/i.test(w));
      files = files.filter((w) => !/^\d+$/.test(w));
      // The first word is what is looked for, unless an option named it. The value of -g is a file again.
      const globs = rest.filter((w, i) => /^(?:-g|--glob|--include|-path)$/i.test(rest[i - 1] ?? ""));
      if (!pattern) files = files.slice(globs.includes(files[0]) ? 0 : 1);
      files.push(...globs);
    }
    files.push(...rest.filter((w) => w.startsWith("-") && w.includes("=")).map((w) => w.slice(w.indexOf("=") + 1)));
    const found = files.find((w) => isEnvFile(w, dir));
    if (found) return found;
  }
  return null;
}

const envMessage = (what, file) => `Blocked ${what} ${path.posix.basename(String(file).replace(/\\/g, "/"))}: it holds real values of this computer. Names of keys are in the example file or where the code reads them. "grep -q '^NAME=' <file>" tells whether one is set. If a value has to change, ask the user to do it.`;

function realExisting(p) {
  if (fs.existsSync(p)) return real(p);
  const parent = path.dirname(p);
  if (parent === p) return path.resolve(p);
  return path.join(realExisting(parent), path.basename(p));
}

function toRepoPosix(filePath, root) {
  if (!filePath) return "";
  const realRoot = real(root);
  const resolved = path.isAbsolute(filePath) ? realExisting(filePath) : realExisting(path.resolve(realRoot, filePath));
  const rel = path.relative(realRoot, resolved).split(path.sep).join("/");
  return rel === ".." || rel.startsWith("../") || path.isAbsolute(rel) ? filePath.replace(/\\/g, "/") : rel;
}

/**
 * Pure inspector for Claude Code PreToolUse payloads.
 * Returns `{ blocked: false }` or `{ blocked: true, rule, message }` without ever echoing matched secrets.
 */
export function inspectToolCall(input, config = {}, root = process.cwd()) {
  if (!input || typeof input !== "object") return { blocked: false };
  const guard = config?.guard;
  if (guard === false) return { blocked: false };
  const secretsOn = guard?.secrets !== false;
  const exfilOn = guard?.exfiltration !== false;
  const allowPaths = Array.isArray(guard?.allowPaths)
    ? guard.allowPaths.filter((p) => typeof p === "string" && p.trim())
    : [];

  const tool = String(input.tool_name ?? "");
  const params = input.tool_input && typeof input.tool_input === "object" ? input.tool_input : {};

  const base = typeof input.cwd === "string" && input.cwd ? input.cwd : root;
  const allowed = (file) => allowPaths.length > 0 && matcher(allowPaths)(toRepoPosix(path.resolve(base, file), root));
  const env = (file) => Boolean(file) && !allowed(file) && (isEnvFile(file, base) || isEnvFile(realExisting(path.resolve(base, file)), base));

  if (tool === "Read" || tool === "Grep") {
    // A search that only names files or counts shows no value.
    if (tool === "Grep" && params.output_mode !== "content") return { blocked: false };
    const glob = tool === "Grep" && typeof params.glob === "string" && !params.glob.startsWith("!") ? params.glob : "";
    const file = String(params.file_path ?? params.path ?? "");
    const hit = env(file) ? file : glob && !allowed(glob) && isEnvFile(glob, file ? path.resolve(base, file) : base) ? glob : null;
    return hit ? { blocked: true, rule: "guard-env-read", message: envMessage(tool === "Read" ? "reading" : "a search in", hit) } : { blocked: false };
  }

  if (tool === "Write" || tool === "Edit" || tool === "MultiEdit") {
    const rawFile = String(params.file_path ?? params.path ?? "");
    const rel = toRepoPosix(rawFile, root);
    if (rel && allowPaths.length && matcher(allowPaths)(rel)) return { blocked: false };
    if (env(rawFile)) return { blocked: true, rule: "guard-env-write", message: envMessage("a change of", rawFile) };
    if (!secretsOn) return { blocked: false };

    const chunks = [];
    if (typeof params.content === "string") chunks.push(params.content);
    if (typeof params.new_string === "string") chunks.push(params.new_string);
    if (Array.isArray(params.edits)) {
      for (const e of params.edits) if (typeof e?.new_string === "string") chunks.push(e.new_string);
    }
    for (const chunk of chunks) {
      const kind = findSecretKind(chunk, { allowIgnore: true });
      if (kind) {
        return {
          blocked: true,
          rule: "guard-secret-write",
          message: `Blocked ${tool} to ${rel || "file"}: detected hardcoded ${kind}. Move credentials to environment variables (or mark intentional synthetic test fixtures with "${IGNORE_MARKER}" or forge.json guard.allowPaths).`,
        };
      }
    }
    return { blocked: false };
  }

  if (tool === "Bash" || tool === "PowerShell") {
    const rawCommand = String(params.command ?? "");
    if (!rawCommand.trim()) return { blocked: false };
    // Collapse shell line continuations (`\` or PowerShell backtick followed by newline) into empty string so token-split evasions (`cu\\\nrl`) reconstruct cleanly.
    const command = rawCommand.replace(/[\\`]\r?\n/g, "");
    if (exfilOn && hasRemotePipe(command)) {
      return {
        blocked: true,
        rule: "guard-remote-pipe",
        message: "Blocked piping remote content directly into a shell/interpreter. Download, inspect, and verify scripts before running them.",
      };
    }
    if (exfilOn && SENSITIVE_PATH_RE.test(command) && EXFIL_PRIMITIVE_RE.test(command)) {
      return {
        blocked: true,
        rule: "guard-exfiltration",
        message: "Blocked shell command combining a sensitive credential path (.env, SSH/AWS/kube/package auth) with a network or exfiltration tool.",
      };
    }
    if (secretsOn) {
      const kind = findSecretKind(command, { allowIgnore: false });
      if (kind) {
        return {
          blocked: true,
          rule: "guard-secret-command",
          message: `Blocked ${tool} command containing a hardcoded ${kind}. Pass secrets via environment variables instead of inline command literals.`,
        };
      }
    }
    const shown = /\.env/i.test(command) ? envRead(command, base, tool === "PowerShell") : null;
    if (shown && !allowed(shown)) return { blocked: true, rule: "guard-env-read", message: envMessage("a command that shows", shown) };
    return { blocked: false };
  }

  return { blocked: false };
}

function main() {
  const input = readInput();
  if (!input || !input.tool_name) process.exit(0);
  const root = projectRoot(input.cwd);
  const rawConfig = readConfig(root);
  // Fail closed on malformed forge.json: enforce default guard protections instead of silently disabling them.
  const config = rawConfig?.error ? {} : rawConfig;
  const result = inspectToolCall(input, config, root);
  if (result.blocked) {
    process.stderr.write(`bieber-forge guard blocked [${result.rule}]: ${result.message}\n`);
    process.exit(2);
  }
  process.exit(0);
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  main();
}
