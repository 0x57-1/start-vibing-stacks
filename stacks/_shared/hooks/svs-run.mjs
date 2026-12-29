#!/usr/bin/env node
// @sv-version: 1.1.0
/**
 * SVS fast TypeScript hook runner — avoids `npx` cold-start overhead on every hook call.
 *
 * Usage:
 *   node "$CLAUDE_PROJECT_DIR/.claude/hooks/svs-run.mjs" <hook-base> [args...]
 *
 * Runtime selection (pure filesystem lookup — zero extra `--version` spawns):
 *   1. `bun` (PATH, ~/.bun/bin, Homebrew) — ~10x faster than `npx tsx`
 *   2. Direct `tsx` binary (<project>/node_modules/.bin/tsx, PATH, Homebrew) — skips `npx`
 *   3. Fallback `npx tsx` — universal safety net
 *
 * Set `SVS_TS_RUNNER=bun|tsx|npx` to force a specific runner (useful for testing/debugging).
 * Fail-open: missing hook file or unrecoverable runner error exits 0 so hooks never lock out the CLI.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const IS_WIN = process.platform === 'win32';

function isRegularFile(p) {
  try {
    return existsSync(p) && statSync(p).isFile();
  } catch {
    return false;
  }
}

function findExecutableOnPath(names, extraDirs = []) {
  const pathDirs = (process.env.PATH || '').split(IS_WIN ? ';' : ':').filter(Boolean);
  const dirs = [...extraDirs, ...pathDirs];
  const seen = new Set();
  for (const dir of dirs) {
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    for (const name of names) {
      const candidate = join(dir, name);
      if (isRegularFile(candidate)) return candidate;
    }
  }
  return null;
}

/**
 * Resolve the fastest available TypeScript runner without spawning sub-processes.
 * Returns `{ kind: 'bun' | 'tsx' | 'npx', command: string, prefixArgs: string[], shell: boolean }`.
 */
export function resolveTsRunner(projectDir = process.cwd()) {
  const forced = (process.env.SVS_TS_RUNNER || '').trim().toLowerCase();
  const home = homedir();

  if (forced !== 'tsx' && forced !== 'npx') {
    const bunNames = IS_WIN ? ['bun.exe', 'bun.cmd'] : ['bun'];
    const bunExtra = IS_WIN
      ? [join(home, '.bun', 'bin')]
      : [join(home, '.bun', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
    const bunBin = findExecutableOnPath(bunNames, bunExtra);
    if (bunBin) {
      return {
        kind: 'bun',
        command: bunBin,
        prefixArgs: [],
        shell: IS_WIN && /\.(cmd|bat)$/i.test(bunBin),
      };
    }
  }

  if (forced !== 'npx') {
    const tsxNames = IS_WIN ? ['tsx.cmd', 'tsx.exe'] : ['tsx'];
    const localBin = projectDir ? join(projectDir, 'node_modules', '.bin') : '';
    const tsxExtra = [
      ...(localBin ? [localBin] : []),
      ...(IS_WIN ? [] : ['/opt/homebrew/bin', '/usr/local/bin']),
    ];
    const tsxBin = findExecutableOnPath(tsxNames, tsxExtra);
    if (tsxBin) {
      return {
        kind: 'tsx',
        command: tsxBin,
        prefixArgs: [],
        shell: IS_WIN && /\.(cmd|bat)$/i.test(tsxBin),
      };
    }
  }

  return {
    kind: 'npx',
    command: 'npx',
    prefixArgs: ['tsx'],
    shell: IS_WIN,
  };
}

function invokeRunner(runner, hookPath, extraArgs, spawnOpts) {
  const args = [...runner.prefixArgs, hookPath, ...extraArgs];
  if (IS_WIN && runner.shell) {
    const quoted = [runner.command, ...args]
      .map((a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a))
      .join(' ');
    return spawnSync(quoted, { ...spawnOpts, shell: true });
  }
  return spawnSync(runner.command, args, { ...spawnOpts, shell: false });
}

/**
 * Execute a TypeScript hook file synchronously using the fastest runner,
 * automatically falling back to `npx tsx` if the preferred binary cannot spawn.
 */
export function runTsHookSync(hookPath, extraArgs = [], spawnOpts = {}) {
  const projectDir =
    spawnOpts.cwd ||
    process.env.CLAUDE_PROJECT_DIR ||
    process.env.CURSOR_PROJECT_DIR ||
    process.env.GROK_WORKSPACE_ROOT ||
    process.cwd();

  const primary = resolveTsRunner(projectDir);
  const res = invokeRunner(primary, hookPath, extraArgs, spawnOpts);

  if (res.error && primary.kind !== 'npx') {
    const fallback = { kind: 'npx', command: 'npx', prefixArgs: ['tsx'], shell: IS_WIN };
    return invokeRunner(fallback, hookPath, extraArgs, spawnOpts);
  }
  return res;
}

function isDirectEntry() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(__filename);
  } catch {
    try {
      return resolve(process.argv[1]) === resolve(__filename);
    } catch {
      return false;
    }
  }
}

if (isDirectEntry()) {
  const hookArg = process.argv[2] || '';
  if (!hookArg) {
    process.exit(0);
  }
  const hookFile = hookArg.endsWith('.ts') ? hookArg : `${hookArg}.ts`;
  const hookPath = join(__dirname, hookFile);
  if (!existsSync(hookPath)) {
    process.exit(0);
  }

  const projectDir =
    process.env.CLAUDE_PROJECT_DIR ||
    process.env.CURSOR_PROJECT_DIR ||
    process.env.GROK_WORKSPACE_ROOT ||
    process.cwd();

  const res = runTsHookSync(hookPath, process.argv.slice(3), {
    cwd: projectDir,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: projectDir,
      SVS_HOST_PPID: process.env.SVS_HOST_PPID || String(process.ppid),
    },
    stdio: 'inherit',
  });

  if (res.error) {
    process.exit(0);
  }
  process.exit(res.status ?? 0);
}
