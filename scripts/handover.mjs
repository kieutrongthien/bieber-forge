// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Bieber Kieu

// What the repository already says about the handover of a project to a client or another developer.
// Read-only, prints JSON. Names of settings and services only, never a value.
import fs from "node:fs";
import path from "node:path";
import { baseline, envNames, exampleKeys } from "./baseline.mjs";
import { docsMap } from "./docs-map.mjs";
import { exists, forgeConfig, git, listFiles, main, print, readText } from "./lib.mjs";
import { scan } from "./scan.mjs";
import { boxes, isOpen, places, readWork } from "../templates/hooks/forge-work.mjs";

const DEPLOY = /(^|\/)(Dockerfile[^/]*|docker-compose[^/]*\.ya?ml|compose[^/]*\.ya?ml|fly\.toml|vercel\.json|netlify\.toml|render\.yaml|wrangler\.(toml|jsonc?)|serverless\.ya?ml|app\.yaml|Procfile|[^/]+\.tf|ecosystem\.config\.\w+|nginx[^/]*\.conf)$|(^|\/)(k8s|helm|deploy|deployment|infra)\/[^/]+$|^\.github\/workflows\/[^/]*(deploy|release|publish)[^/]*\.ya?ml$/i;

const sections = (text, re) => {
  const lines = text.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/);
  const at = lines.findIndex((l) => /^#{2,3}\s/.test(l) && re.test(l));
  if (at === -1) return "";
  const end = lines.slice(at + 1).findIndex((l) => /^#{1,3}\s/.test(l));
  return lines.slice(at + 1, end === -1 ? undefined : at + 1 + end).join("\n").trim();
};

export function handover(dir) {
  const files = listFiles(dir);
  const map = docsMap(dir, { files });
  const seen = scan(dir);
  const { config } = forgeConfig(dir);
  const text = (f) => readText(path.join(dir, f)) ?? "";
  const brief = ["docs/project-brief.md", ".claude/project-brief.md"].find((f) => exists(dir, f)) ?? null;
  const keys = exampleKeys(dir, files);
  const { archive } = places(config);

  const archived = (fs.existsSync(path.join(dir, archive)) ? fs.readdirSync(path.join(dir, archive)) : []).filter((f) => f.endsWith(".md")).map((name) => {
    const body = text(`${archive}/${name}`);
    const b = boxes(body);
    return { file: `${archive}/${name}`, title: body.match(/^#\s+(.+)$/m)?.[1].trim() ?? name, result: body.split(/\r?\n/).slice(1).find((l) => l.trim())?.trim().slice(0, 240) ?? "", checksSeen: b.ticked, checksNotSeen: b.open };
  });

  const images = new Set();
  for (const f of files.filter((x) => /(^|\/)(docker-)?compose[^/]*\.ya?ml$/.test(x)).slice(0, 10)) for (const m of text(f).matchAll(/^\s*image:\s*["']?([^\s"'@]+)/gm)) if (!m[1].includes("$")) images.add(m[1]);

  const marks = [];
  for (const f of files.filter((x) => /\.(ts|tsx|js|jsx|mjs|cjs|vue|php|java|kt|rs|go|py|rb|cs)$/i.test(x) && !/^\.claude\/|(^|\/)(node_modules[^/]*|vendors?|dist|build)\//.test(x)).slice(0, 5000)) {
    text(f).split(/\r?\n/).forEach((l, i) => { const m = l.match(/(?:\/\/|#|\*|--)\s*(TODO|FIXME|HACK|XXX)\b[:\s]*(.*)$/); if (m) marks.push({ at: `${f}:${i + 1}`, says: `${m[1]} ${m[2].trim().slice(0, 100)}`.trim() }); });
  }

  const latest = (git(dir, "tag", "--sort=-creatordate") ?? "").split("\n").filter(Boolean)[0] ?? null;
  return {
    project: { stacks: seen.stacks, branch: seen.git.branch, lastCommit: git(dir, "log", "-1", "--format=%h %ad %s", "--date=short"), latestTag: latest, commitsSinceTag: latest ? Number(git(dir, "rev-list", "--count", `${latest}..HEAD`) ?? 0) : null, uncommitted: seen.git.dirty },
    brief,
    commands: seen.commands.local,
    check: config.check?.command ?? null,
    settings: [...envNames(dir, files)].map(([name, u]) => ({ name, readIn: u.file, hasDefault: u.fallback, inExample: keys.has(name) })).sort((a, b) => a.name.localeCompare(b.name)),
    services: [...images],
    deployFiles: files.filter((f) => DEPLOY.test(f) && !/^\.claude\//.test(f)).slice(0, 40),
    accepted: archived,
    requirements: brief ? [...text(brief).matchAll(/^\|\s*(REQ-\d+)\s*\|\s*([^|]+)\|/gm)].map((m) => ({ id: m[1], text: m[2].trim() })) : [],
    openWork: readWork(dir, config).filter(isOpen).map((w) => ({ file: w.file, title: w.title, status: w.status, checks: `${w.seen} of ${w.checks} seen`, next: w.next })),
    knownProblems: brief ? sections(text(brief), /known (problems|faults|issues)/i) : "",
    marksInCode: { count: marks.length, first: marks.slice(0, 15) },
    documents: map.docs.filter((d) => d.kind === "entry" || (d.kind === "doc" && d.reachable)).map((d) => d.file).slice(0, 40),
    notMet: baseline(dir, { files, map }).filter((p) => p.met !== true).map(({ id, level, met, seen: why }) => ({ id, level, state: met === null ? "a person has to look" : "missing", why })),
  };
}

if (process.argv[1]?.endsWith("handover.mjs")) main(() => print(handover(path.resolve(process.argv[2] ?? "."))));
