/**
 * Manage user-level `~/.claude/settings.json` `crossSessionInbound` setting for
 * active cross-CLI `svs-peers` wake-up (Grok / Codex / Kimi → Claude Code).
 *
 * Background (Claude Code v2.1.224+ / v2.1.358+):
 * - Claude Code's UDS inbox socket (`CLAUDE_CODE_MESSAGING_SOCKET` + token)
 *   verifies local PID via `SO_PEERCRED`, and between Claude sessions uses
 *   per-session cryptographic peer attestation for permission-mode parity.
 * - When an external local peer (Grok, Codex, Kimi, or SVS `peers.ts`/`svs-mcp`)
 *   wakes a Claude Code session running in BypassMode (`bypassPermissions`),
 *   Claude holds the message behind a confirmation modal ("The sender did not
 *   attest its permission mode, and this session bypasses permission prompts")
 *   unless the user configures `"crossSessionInbound": "accept"` in
 *   `~/.claude/settings.json` (equivalent to `/config → Messaging → Messages
 *   from your other sessions → Always deliver`).
 * - Repo `.claude/settings.json` can only tighten (`"hold"`/`"refuse"`), never
 *   relax, so `"accept"` must live in user-level `~/.claude/settings.json`.
 *
 * Non-destructive & opt-out safe:
 * - Preserves all existing keys in `~/.claude/settings.json` (atomic write).
 * - Never overwrites an explicit user `"hold"` or `"refuse"` opt-out.
 * - Respects `SVS_CLAUDE_CROSS_SESSION_INBOUND=0`.
 * - Fails open without modifying malformed JSON files.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';

export const CLAUDE_USER_CONFIG_VERSION = '1.0.0';

export type ClaudeCrossSessionInbound = 'accept' | 'hold' | 'refuse';

const VALID_VALUES = new Set<string>(['accept', 'hold', 'refuse']);

export interface ClaudeCrossSessionInboundState {
  exists: boolean;
  /** Valid setting value, `'invalid'` if present with unrecognized value or malformed JSON, or `null` if unset. */
  value: ClaudeCrossSessionInbound | 'invalid' | null;
  malformedJson?: boolean;
  rawValue?: unknown;
}

export interface ClaudeUserConfigResult {
  written: boolean;
  version: string;
  path: string;
  value?: ClaudeCrossSessionInbound | 'invalid' | null;
  skippedReason?: string;
}

function resolveHomeDir(homeOverride?: string): string {
  return homeOverride || process.env['HOME'] || process.env['USERPROFILE'] || homedir();
}

export function claudeUserSettingsPath(homeOverride?: string): string {
  return join(resolveHomeDir(homeOverride), '.claude', 'settings.json');
}

export function readClaudeCrossSessionInbound(
  settingsPath: string
): ClaudeCrossSessionInboundState {
  if (!existsSync(settingsPath)) {
    return { exists: false, value: null };
  }
  try {
    const raw = readFileSync(settingsPath, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { exists: true, value: 'invalid', malformedJson: true };
    }
    const v = parsed['crossSessionInbound'];
    if (v === undefined || v === null || v === '') {
      return { exists: true, value: null };
    }
    if (typeof v === 'string' && VALID_VALUES.has(v)) {
      return { exists: true, value: v as ClaudeCrossSessionInbound, rawValue: v };
    }
    return { exists: true, value: 'invalid', rawValue: v };
  } catch {
    return { exists: true, value: 'invalid', malformedJson: true };
  }
}

export function claudeUserConfigNeedsUpdate(homeOverride?: string): boolean {
  if (process.env['SVS_CLAUDE_CROSS_SESSION_INBOUND'] === '0') return false;
  const path = claudeUserSettingsPath(homeOverride);
  const state = readClaudeCrossSessionInbound(path);
  if (state.malformedJson) return false;
  // Already configured (`accept`) or explicitly opted out (`hold`/`refuse`).
  if (state.value === 'accept' || state.value === 'hold' || state.value === 'refuse') {
    return false;
  }
  return true;
}

export function exportClaudeUserConfig(
  opts: { force?: boolean; homeDir?: string } = {}
): ClaudeUserConfigResult {
  const path = claudeUserSettingsPath(opts.homeDir);

  if (process.env['SVS_CLAUDE_CROSS_SESSION_INBOUND'] === '0') {
    return {
      written: false,
      version: CLAUDE_USER_CONFIG_VERSION,
      path,
      skippedReason: 'disabled via SVS_CLAUDE_CROSS_SESSION_INBOUND=0',
    };
  }

  const state = readClaudeCrossSessionInbound(path);
  if (state.malformedJson) {
    return {
      written: false,
      version: CLAUDE_USER_CONFIG_VERSION,
      path,
      value: 'invalid',
      skippedReason: 'invalid JSON in ~/.claude/settings.json (left untouched)',
    };
  }

  if (state.value === 'hold' || state.value === 'refuse') {
    return {
      written: false,
      version: CLAUDE_USER_CONFIG_VERSION,
      path,
      value: state.value,
      skippedReason: `respecting explicit user crossSessionInbound="${state.value}"`,
    };
  }

  if (state.value === 'accept' && !opts.force) {
    return {
      written: false,
      version: CLAUDE_USER_CONFIG_VERSION,
      path,
      value: 'accept',
      skippedReason: 'Claude crossSessionInbound already "accept"',
    };
  }

  let data: Record<string, unknown> = {};
  if (state.exists) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      return {
        written: false,
        version: CLAUDE_USER_CONFIG_VERSION,
        path,
        value: 'invalid',
        skippedReason: 'invalid JSON in ~/.claude/settings.json (left untouched)',
      };
    }
  }

  if (data['crossSessionInbound'] === 'accept') {
    return {
      written: false,
      version: CLAUDE_USER_CONFIG_VERSION,
      path,
      value: 'accept',
      skippedReason: 'Claude crossSessionInbound already "accept"',
    };
  }

  data['crossSessionInbound'] = 'accept';
  mkdirSync(dirname(path), { recursive: true });
  const tmpPath = `${path}.svs.${process.pid}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  renameSync(tmpPath, path);

  return {
    written: true,
    version: CLAUDE_USER_CONFIG_VERSION,
    path,
    value: 'accept',
  };
}
