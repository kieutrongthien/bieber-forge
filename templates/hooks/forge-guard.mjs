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
  { name: "Anthropic API key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { name: "OpenAI API key", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: "AWS access key ID", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "GitHub personal/OAuth token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { name: "GitHub fine-grained PAT", re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/ },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "Slack token", re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { name: "Stripe live secret key", re: /\bsk_live_[0-9A-Za-z]{16,}\b/ },
  { name: "private key block", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
];

// Sensitive credential files (explicitly excluding .env.example / .env.sample / .env.template).
const SENSITIVE_PATH_RE = /(?:^|[\s"'`<=~/$\\@])(?:\.env(?!\.(?:example|sample|template)\b)(?:\.[A-Za-z0-9_.-]+)?|\.ssh[\\/]|id_(?:rsa|ed25519|ecdsa|dsa)\b|\.aws[\\/]credentials\b|\.kube[\\/]config\b|\.npmrc\b|\.pypirc\b|\.netrc\b)/i;
const EXFIL_PRIMITIVE_RE = /\b(?:curl|wget|nc|ncat|netcat|scp|sftp|rsync|ftp|Invoke-WebRequest|Invoke-RestMethod|iwr|irm|Start-BitsTransfer|nslookup|dig)\b|(?:python3?\s+-c|node\s+-e)\b[\s\S]*\b(?:http|https|fetch|urllib|requests|socket|net)\b/i;
const REMOTE_PIPE_RE = /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sudo\s+)?(?:sh|bash|zsh|dash|pwsh|powershell|node|python3?)\b|\b(?:Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b[^|\n]*\|\s*(?:iex|Invoke-Expression)\b/i;

function findSecretKind(text) {
  if (!text) return null;
  for (const line of String(text).split(/\r?\n/)) {
    if (!line || line.includes(IGNORE_MARKER)) continue;
    for (const rule of SECRET_RULES) {
      const m = line.match(rule.re);
      if (!m) continue;
      if (PLACEHOLDER_RE.test(m[0])) continue;
      return rule.name;
    }
  }
  return null;
}

function toRepoPosix(filePath, root) {
  if (!filePath) return "";
  const resolved = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(root, filePath);
  const rel = path.relative(path.resolve(root), resolved).split(path.sep).join("/");
  return rel.startsWith("..") ? filePath.replace(/\\/g, "/") : rel;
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
  const allowPaths = Array.isArray(guard?.allowPaths) ? guard.allowPaths : [];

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
      const kind = findSecretKind(chunk);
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
    const command = String(params.command ?? "");
    if (!command.trim() || command.includes(IGNORE_MARKER)) return { blocked: false };
    if (exfilOn && REMOTE_PIPE_RE.test(command)) {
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
      const kind = findSecretKind(command);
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
  const config = readConfig(root);
  if (config?.error) process.exit(0);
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
