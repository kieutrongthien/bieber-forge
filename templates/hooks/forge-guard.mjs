// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu
//
// Installed by Bieber Forge and updated by it. Change .claude/forge.json, not this file.
// Deterministic PreToolUse security guard: blocks hardcoded secret writes, sensitive-path
// exfiltration, and remote pipe-to-shell commands before execution (exit code 2).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { matcher, projectRoot, readConfig, readInput } from "./forge-common.mjs";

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

  if (tool === "Write" || tool === "Edit" || tool === "MultiEdit") {
    if (!secretsOn) return { blocked: false };
    const rawFile = String(params.file_path ?? params.path ?? "");
    const rel = toRepoPosix(rawFile, root);
    if (rel && allowPaths.length && matcher(allowPaths)(rel)) return { blocked: false };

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
