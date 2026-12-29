/**
 * Phase 4: export shared policy pack → `.cursor/rules/*.mdc` (alwaysApply).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PACKAGE_ROOT = resolve(__dirname, '../..');
const POLICY_PACK = join(PACKAGE_ROOT, 'stacks', '_shared', 'targets', 'policy-pack.md');

/** Bump when the .mdc shape, .cursor/cli.json, or packed policy text changes. */
export const CURSOR_RULES_VERSION = '2.9.0';

export const CURSOR_RULES_REL = '.cursor/rules/svs-policy.mdc';
export const CURSOR_CLI_CONFIG_REL = '.cursor/cli.json';

const CURSOR_CLI_DEFAULT_ALLOW = [
  'Read(**)',
  'Write(**)',
  'Shell(git:*)',
  'Shell(npm:*)',
  'Shell(npx:*)',
  'Shell(pnpm:*)',
  'Shell(bun:*)',
  'Shell(node:*)',
  'Shell(php:*)',
  'Shell(composer:*)',
  'Shell(python3:*)',
  'Shell(pytest:*)',
  'Shell(cargo:*)',
  'Shell(rustc:*)',
  'Shell(rustup:*)',
  'Shell(swift:*)',
  'Shell(xcodebuild:*)',
  'Mcp(*:*)',
];

const CURSOR_CLI_DEFAULT_DENY = [
  'Read(.env)',
  'Read(.env.*)',
  'Write(**/.env)',
  'Write(**/.env.*)',
  'Write(**/*.key)',
  'Write(**/*.pem)',
  'Shell(rm:-rf /)',
];

export interface CursorRulesResult {
  written: boolean;
  path: string;
  version: string;
  skippedReason?: string;
}

function loadPolicyBody(): string {
  if (!existsSync(POLICY_PACK)) {
    return 'Policy pack missing from start-vibing-stacks install.\n';
  }
  return readFileSync(POLICY_PACK, 'utf8').replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, '');
}

function parseInstalledCursorRulesVersion(file: string): string | null {
  if (!existsSync(file)) return null;
  try {
    const content = readFileSync(file, 'utf8');
    const fm = /^---\s*\r?\n([\s\S]*?)\r?\n---/.exec(content);
    if (!fm) return null;
    const v = /^svs-version:\s*["']?([0-9]+\.[0-9]+\.[0-9]+)["']?\s*$/m.exec(fm[1] ?? '');
    return v?.[1] ?? null;
  } catch {
    return null;
  }
}

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export function cursorRulesNeedsUpdate(projectDir: string): {
  missing: boolean;
  outdated: boolean;
  installedVersion: string | null;
} {
  const dest = join(projectDir, CURSOR_RULES_REL);
  const cliDest = join(projectDir, CURSOR_CLI_CONFIG_REL);
  const missing = !existsSync(dest) || !existsSync(cliDest);
  const installedVersion = parseInstalledCursorRulesVersion(dest);
  if (missing) return { missing: true, outdated: false, installedVersion };
  if (!installedVersion) return { missing: false, outdated: true, installedVersion: null };
  return {
    missing: false,
    outdated: compareSemver(installedVersion, CURSOR_RULES_VERSION) < 0,
    installedVersion,
  };
}

/**
 * Write `.cursor/rules/svs-policy.mdc` with alwaysApply from the shared policy pack.
 */
export function exportCursorRules(
  projectDir: string,
  opts: { force?: boolean } = {}
): CursorRulesResult {
  const dest = join(projectDir, CURSOR_RULES_REL);
  const need = cursorRulesNeedsUpdate(projectDir);
  if (!opts.force && !need.missing && !need.outdated) {
    return {
      written: false,
      path: dest,
      version: CURSOR_RULES_VERSION,
      skippedReason: `Cursor rules current (svs-version ${need.installedVersion})`,
    };
  }

  const body = [
    '---',
    `description: start-vibing-stacks shared engineering, security, and multi-instance policy`,
    'alwaysApply: true',
    `svs-version: ${CURSOR_RULES_VERSION}`,
    'generated-by: start-vibing-stacks',
    '---',
    '',
    '# start-vibing-stacks — Cursor policy',
    '',
    '> Always-on project rule. Source: `stacks/_shared/targets/policy-pack.md`.',
    '> Full Claude memories: `.claude/memories/`. Shared twin: root `AGENTS.md`.',
    '> Refresh: `npx start-vibing-stacks migrate --target cursor --apply`',
    '',
    loadPolicyBody().trim(),
    '',
  ].join('\n');

  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, body);
  exportCursorCliConfig(projectDir, { force: opts.force });
  return { written: true, path: dest, version: CURSOR_RULES_VERSION };
}

/**
 * Non-destructive merge of project-level Cursor CLI permissions (`.cursor/cli.json`).
 * Gives Cursor Agent CLI smooth Bypass-like dev ergonomics (Read/Write/dev Shell/MCPs)
 * while keeping secret-file deny guardrails intact. Preserves any user rules.
 */
export function exportCursorCliConfig(
  projectDir: string,
  opts: { force?: boolean } = {}
): { written: boolean; path: string } {
  const dest = join(projectDir, CURSOR_CLI_CONFIG_REL);
  let existing: Record<string, unknown> = {};
  const hadFile = existsSync(dest);
  if (hadFile) {
    try {
      const parsed = JSON.parse(readFileSync(dest, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existing = parsed as Record<string, unknown>;
      }
    } catch {
      return { written: false, path: dest };
    }
  }

  const prevPerms =
    existing.permissions && typeof existing.permissions === 'object' && !Array.isArray(existing.permissions)
      ? (existing.permissions as { allow?: unknown; deny?: unknown })
      : {};
  const prevAllow = Array.isArray(prevPerms.allow) ? prevPerms.allow.filter((x): x is string => typeof x === 'string') : [];
  const prevDeny = Array.isArray(prevPerms.deny) ? prevPerms.deny.filter((x): x is string => typeof x === 'string') : [];

  const mergedAllow = [...new Set([...prevAllow, ...CURSOR_CLI_DEFAULT_ALLOW])];
  const mergedDeny = [...new Set([...prevDeny, ...CURSOR_CLI_DEFAULT_DENY])];

  const unchanged =
    hadFile &&
    !opts.force &&
    mergedAllow.length === prevAllow.length &&
    mergedDeny.length === prevDeny.length;
  if (unchanged) {
    return { written: false, path: dest };
  }

  const next = {
    ...existing,
    permissions: {
      ...prevPerms,
      allow: mergedAllow,
      deny: mergedDeny,
    },
  };
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, JSON.stringify(next, null, 2) + '\n');
  return { written: true, path: dest };
}
