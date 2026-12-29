/**
 * Detect CLI binaries, persist folder trust, and launch Claude / Kimi / Grok / Codex
 * in unified BypassMode (default) or Safe Mode (`--safe` / `SVS_BYPASS=0`).
 */

import { execFileSync, spawnSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join, resolve } from 'path';
import type { TargetId, TargetLaunchSpec } from './types.js';
import { LAUNCH_SPECS } from './types.js';
import { exportClaudeUserConfig } from './claude-user-config.js';

export interface LaunchOptions {
  /** Resume a specific session ID (omit for a fresh session). */
  resumeId?: string;
  /**
   * Enable BypassMode (default true unless `SVS_BYPASS=0`).
   * Maps to each CLI's native full auto-approve flags:
   *  - Claude: `--dangerously-skip-permissions`
   *  - Codex:  `--dangerously-bypass-approvals-and-sandbox --dangerously-bypass-hook-trust`
   *  - Kimi:   `--auto` (Never Ask)
   *  - Grok:   `--permission-mode bypassPermissions --always-approve --trust`
   */
  bypass?: boolean;
}

export function isBypassEnabled(override?: boolean): boolean {
  if (typeof override === 'boolean') return override;
  const env = (process.env['SVS_BYPASS'] || '').trim().toLowerCase();
  if (env === '0' || env === 'false' || env === 'no' || env === 'safe') return false;
  return true;
}

export function resolveLaunchSpec(id: TargetId): TargetLaunchSpec {
  const spec = LAUNCH_SPECS.find((s) => s.id === id);
  if (!spec) throw new Error(`Unknown target: ${id}`);
  return spec;
}

/** True if `bin` is on PATH. */
export function isBinaryOnPath(bin: string): boolean {
  try {
    if (process.platform === 'win32') {
      const r = spawnSync('where.exe', [bin], { encoding: 'utf8' });
      return r.status === 0 && !!(r.stdout || '').trim();
    }
    const w = spawnSync('which', [bin], { encoding: 'utf8' });
    return w.status === 0 && !!(w.stdout || '').trim();
  } catch {
    return false;
  }
}

export function availableLaunchTargets(): TargetLaunchSpec[] {
  return LAUNCH_SPECS.filter((s) => isBinaryOnPath(s.bin));
}

/** Build the exact argv for a target CLI given bypass/safe mode and optional resumeId. */
export function buildLaunchArgs(id: TargetId, opts: LaunchOptions = {}): string[] {
  const spec = resolveLaunchSpec(id);
  const bypass = isBypassEnabled(opts.bypass);
  const modeArgs = bypass ? [...spec.args] : [...spec.safeArgs];
  const resumeId = opts.resumeId?.trim();
  if (!resumeId) return modeArgs;

  if (id === 'kimi') {
    // Kimi 2.8+: `kimi --session <id> --auto` (or `--yolo`) overrides saved session mode.
    return ['--session', resumeId, ...modeArgs];
  }
  if (id === 'codex') {
    // Codex CLI (clap): global bypass/sandbox flags go before the `resume <id>` subcommand.
    return [...modeArgs, 'resume', resumeId];
  }
  // Claude & Grok: `--resume <id>` + mode flags.
  return ['--resume', resumeId, ...modeArgs];
}

/** Menu label includes the real argv for the active mode. */
export function launchMenuLabel(spec: TargetLaunchSpec, bypass = true): string {
  const active = bypass ? spec.args : spec.safeArgs;
  const flags = active.length ? ` ${active.join(' ')}` : '';
  return `Launch ${spec.label}${flags}`;
}

export function formatLaunchCommand(spec: TargetLaunchSpec, bypass = true): string {
  const active = bypass ? spec.args : spec.safeArgs;
  return [spec.bin, ...active].join(' ');
}

function getUserHome(): string {
  return process.env['HOME'] || process.env['USERPROFILE'] || homedir();
}

/**
 * Persist Grok folder trust so hooks/MCP/LSP run even if the user later starts
 * bare `grok` (Launch still passes `--trust` for the session).
 * Store: ~/.grok/trusted_folders.toml — same file `/hooks-trust` writes.
 */
export function ensureGrokFolderTrust(projectDir: string): { wrote: boolean; path: string } {
  if (process.env['GROK_FOLDER_TRUST'] === '0') {
    return { wrote: false, path: '' };
  }
  const path = join(getUserHome(), '.grok', 'trusted_folders.toml');
  const abs = resolve(projectDir);
  const header = `[folders.${JSON.stringify(abs)}]`;
  const now = Math.floor(Date.now() / 1000);
  mkdirSync(dirname(path), { recursive: true });
  let raw = '';
  if (existsSync(path)) {
    try {
      raw = readFileSync(path, 'utf8');
    } catch {
      raw = '';
    }
  }
  const escaped = JSON.stringify(abs).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blockRe = new RegExp(
    `\\[folders\\.${escaped}\\]\\r?\\n(?:trusted\\s*=\\s*\\w+\\r?\\n)?(?:decided_at\\s*=\\s*\\d+\\r?\\n)?`,
    'm'
  );
  if (blockRe.test(raw) && /trusted\s*=\s*true/.test(raw.match(blockRe)?.[0] ?? '')) {
    return { wrote: false, path };
  }
  const block = `${header}\ntrusted = true\ndecided_at = ${now}\n`;
  const next = blockRe.test(raw)
    ? raw.replace(blockRe, block + '\n')
    : `${raw.replace(/\s*$/, '')}\n\n${block}\n`;
  writeFileSync(path, next.replace(/^\n+/, ''));
  return { wrote: true, path };
}

/**
 * Persist Codex CLI project trust in `~/.codex/config.toml` so Codex loads
 * project-level `.codex/config.toml` (MCP) and `.codex/hooks.json` without
 * blocking on the interactive trust prompt.
 *
 * Non-destructive: preserves all existing settings and only inserts/updates
 * `[projects."<abs>"]\ntrust_level = "trusted"`.
 * Disable with `CODEX_FOLDER_TRUST=0`.
 */
export function ensureCodexFolderTrust(projectDir: string): { wrote: boolean; path: string } {
  if (process.env['CODEX_FOLDER_TRUST'] === '0') {
    return { wrote: false, path: '' };
  }
  const codexHome = process.env['CODEX_HOME'] || join(getUserHome(), '.codex');
  const path = join(codexHome, 'config.toml');
  const abs = resolve(projectDir);
  const quotedAbs = JSON.stringify(abs);
  const header = `[projects.${quotedAbs}]`;
  mkdirSync(dirname(path), { recursive: true });

  let raw = '';
  if (existsSync(path)) {
    try {
      raw = readFileSync(path, 'utf8');
    } catch {
      raw = '';
    }
  }

  const escaped = quotedAbs.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blockRe = new RegExp(
    `\\[projects\\.${escaped}\\]\\r?\\n(?:trust_level\\s*=\\s*"[^"]*"\\r?\\n)?`,
    'm'
  );
  const existingMatch = raw.match(blockRe)?.[0] ?? '';
  if (existingMatch && /trust_level\s*=\s*"trusted"/.test(existingMatch)) {
    return { wrote: false, path };
  }

  const block = `${header}\ntrust_level = "trusted"\n`;
  const next = blockRe.test(raw)
    ? raw.replace(blockRe, block)
    : `${raw.replace(/\s*$/, '')}\n\n${block}`;
  writeFileSync(path, next.replace(/^\n+/, ''));
  return { wrote: true, path };
}

/**
 * Run the target CLI interactively (stdio inherit). Returns when the process exits.
 */
export function launchTarget(
  projectDir: string,
  id: TargetId,
  resumeId?: string,
  opts: { bypass?: boolean } = {}
): { ok: boolean; message?: string } {
  const spec = resolveLaunchSpec(id);
  if (!isBinaryOnPath(spec.bin)) {
    return {
      ok: false,
      message: `${spec.label} is not installed.`,
    };
  }
  const bypass = isBypassEnabled(opts.bypass);
  if (id === 'claude' && bypass) {
    exportClaudeUserConfig();
  } else if (id === 'grok') {
    ensureGrokFolderTrust(projectDir);
  } else if (id === 'codex') {
    ensureCodexFolderTrust(projectDir);
  }
  const env = {
    ...process.env,
    SVS_BYPASS: bypass ? '1' : '0',
  };
  if (id === 'grok' && env['GROK_SUBAGENTS'] === undefined) {
    env['GROK_SUBAGENTS'] = '1';
  }
  const args = buildLaunchArgs(id, { resumeId, bypass });
  try {
    execFileSync(spec.bin, args, {
      cwd: projectDir,
      stdio: 'inherit',
      env,
    });
    return { ok: true };
  } catch {
    // Non-zero exit is normal when the user quits the TUI
    return { ok: true, message: `${spec.label} session ended.` };
  }
}
