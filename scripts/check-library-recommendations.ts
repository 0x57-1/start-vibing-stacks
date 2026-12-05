#!/usr/bin/env npx tsx

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALL_SECURITY_FLOORS,
  evaluateVersionAgainstRule,
  type SecurityFloorRule,
} from '../src/security-floors.js';

export interface RecommendationFinding {
  file: string;
  line: number;
  detail: string;
}

const FRESHNESS_FLOORS: SecurityFloorRule[] = [
  {
    pkg: 'react',
    ecosystem: 'npm',
    minVersion: '19.3.1',
    advisory: 'React 19.3.1 current secure new-project floor',
  },
  {
    pkg: 'expo',
    ecosystem: 'npm',
    minVersion: '58.0.0',
    advisory: 'Expo SDK 58 current supported template floor',
  },
  {
    pkg: 'expo-router',
    ecosystem: 'npm',
    minVersion: '58.0.0',
    advisory: 'Expo Router aligned with SDK 58',
  },
  {
    pkg: 'react-native',
    ecosystem: 'npm',
    minVersion: '0.88.1',
    advisory: 'React Native 0.88 current template floor',
  },
];

const RULES = [...ALL_SECURITY_FLOORS, ...FRESHNESS_FLOORS];
const RULE_BY_PACKAGE = new Map(RULES.map((rule) => [rule.pkg.toLowerCase(), rule]));
const TEXT_EXTENSIONS = new Set(['.md', '.mdc', '.json', '.toml', '.txt', '.yaml', '.yml']);
const IGNORED_SEGMENTS = new Set([
  '.git',
  'dist',
  'node_modules',
  'upstream',
  'research-cache',
  'codebase-knowledge',
]);

function listFiles(root: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || IGNORED_SEGMENTS.has(entry.name)) continue;
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(absolute));
    else if (TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push(absolute);
  }
  return files;
}

function normalizedPackageName(raw: string): string {
  return raw.toLowerCase().replace(/_/g, '-');
}

function checkRecommendation(
  pkgRaw: string,
  version: string,
  file: string,
  line: number,
): RecommendationFinding | null {
  const pkg = normalizedPackageName(pkgRaw);
  const rule = RULE_BY_PACKAGE.get(pkg);
  if (!rule) return null;
  const detail = evaluateVersionAgainstRule(version, rule);
  return detail ? { file, line, detail } : null;
}

function scanPackageJson(
  absolute: string,
  relative: string,
): RecommendationFinding[] {
  let parsed: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };
  let text: string;
  try {
    text = fs.readFileSync(absolute, 'utf8');
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    return [];
  }
  const findings: RecommendationFinding[] = [];
  const dependencies = {
    ...parsed.dependencies,
    ...parsed.devDependencies,
    ...parsed.peerDependencies,
  };
  for (const [pkg, version] of Object.entries(dependencies)) {
    const lineIndex = text.split(/\r?\n/).findIndex((candidate) =>
      candidate.includes(`"${pkg}"`),
    );
    const line = lineIndex >= 0 ? lineIndex + 1 : 1;
    const finding = checkRecommendation(pkg, version, relative, line);
    if (finding) findings.push(finding);
  }
  return findings;
}

function scanRecommendationLine(
  lineText: string,
  file: string,
  line: number,
): RecommendationFinding[] {
  const trimmed = lineText.trim();
  const command =
    /(?:npm|pnpm|yarn|bun)\s+(?:add|install)\b|uv\s+add\b|pip(?:3)?\s+install\b|composer\s+require\b/.test(
      trimmed,
    );
  const basename = path.posix.basename(file);
  const manifest =
    ['package.json', 'composer.json', 'pyproject.toml', 'uv.lock', 'poetry.lock'].includes(
      basename,
    ) || /^requirements.*\.txt$/i.test(basename);
  const recommendation =
    !command &&
    !manifest &&
    /(?:>=|≥)/.test(trimmed) &&
    !/\b(?:vulnerable|affected|insecure|wrong|forbidden|older)\b/i.test(trimmed) &&
    !/\b(?:updated|synced|previous|history)\b.*\bfloors?\b/i.test(trimmed);
  if (!command && !manifest && !recommendation) {
    return [];
  }

  const findings: RecommendationFinding[] = [];
  for (const rule of RULES) {
    const escaped = rule.pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const npmPattern = new RegExp(
      `(?:^|\\s)["']?${escaped}@([~^]?[0-9][^\\s"'\\\`]*)(?=["']?(?:\\s|$))`,
      'i',
    );
    const pythonPattern = new RegExp(
      `(?:^|\\s)["']?${escaped}(?:\\[[^\\]]+\\])?\\s*(?:==|>=|~=)\\s*([0-9][^\\s,;"'\\\`]*)(?=["']?(?:\\s|$))`,
      'i',
    );
    const composerPattern = new RegExp(
      `(?:^|\\s)["']?${escaped}:([~^]?[0-9][^\\s"'\\\`]*)(?=["']?(?:\\s|$))`,
      'i',
    );
    const manifestPattern = new RegExp(
      `["']?${escaped}["']?\\s*(?:=|:)\\s*["']([~^]?[0-9][^\\s,;"']*)["']`,
      'i',
    );
    if (command || manifest) {
      const match =
        npmPattern.exec(trimmed) ??
        pythonPattern.exec(trimmed) ??
        composerPattern.exec(trimmed) ??
        manifestPattern.exec(trimmed);
      if (match?.[1]) {
        const finding = checkRecommendation(rule.pkg, match[1], file, line);
        if (finding) findings.push(finding);
      }
    }

    if (recommendation) {
      const markerPattern = new RegExp(
        `${escaped}(?:[\\s\`*_()]|&gt;){0,24}(?:>=|≥)\\s*[\\\`*_]*`,
        'i',
      );
      const marker = markerPattern.exec(trimmed);
      if (!marker) continue;
      const remainder = trimmed.slice(marker.index + marker[0].length);
      const segment =
        remainder.split(
          /\s+(?:—|–|\+)|[,;|]|\s+(?:and|with|or)\s+(?=@?[a-z][\w@/.-]*\s*(?:>=|≥|@))/i,
          1,
        )[0] ?? '';
      for (const version of segment.match(/[0-9]+(?:\.[0-9]+){1,2}/g) ?? []) {
        const finding = checkRecommendation(rule.pkg, version, file, line);
        if (finding) findings.push(finding);
      }
    }
  }
  return findings;
}

export function scanLibraryRecommendations(root: string): RecommendationFinding[] {
  const findings: RecommendationFinding[] = [];
  for (const absolute of listFiles(root)) {
    const relative = path.relative(root, absolute).replaceAll('\\', '/');
    if (path.basename(absolute) === 'package.json') {
      findings.push(...scanPackageJson(absolute, relative));
      continue;
    }
    const lines = fs.readFileSync(absolute, 'utf8').split(/\r?\n/);
    lines.forEach((text, index) => {
      findings.push(...scanRecommendationLine(text, relative, index + 1));
    });
  }
  return findings;
}

function main(): void {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(process.argv[2] ?? path.join(scriptDir, '..'));
  const findings = scanLibraryRecommendations(root);
  if (findings.length > 0) {
    console.error(`Library recommendation gate failed with ${findings.length} finding(s):`);
    for (const finding of findings) {
      console.error(`- ${finding.file}:${finding.line}: ${finding.detail}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log('Library recommendation gate passed: no stale or unsafe pinned recommendations found.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
