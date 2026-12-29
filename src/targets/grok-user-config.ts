/**
 * Write user-level ~/.grok/config.toml SVS:COMPAT block.
 *
 * Grok docs (Claude Code Compatibility):
 * - Loads ~/.claude.json MCP + Claude plugins (incl. vercel OAuth) by default
 * - Project .grok/config.toml may only set mcp_servers / plugins / permission
 * - [compat.*] belongs in ~/.grok/config.toml only
 *
 * Without this block, every Grok session merges global Claude MCP + vercel
 * plugin and often hangs on OAuth before skills/hooks/agents appear.
 *
 * skills=false: Claude global trees (e.g. cybersecurity-suite ~750 SKILL.md)
 * make session.create take many minutes. Native skills stay in .grok/skills/.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';

export const GROK_USER_CONFIG_VERSION = '1.3.0';

const COMPAT_BLOCK_RE = /# SVS:COMPAT:START[\s\S]*?# SVS:COMPAT:END\n?/;

export interface GrokUserConfigResult {
  written: boolean;
  version: string;
  path: string;
  skippedReason?: string;
}

function homeDir(): string {
  return process.env['HOME'] || process.env['USERPROFILE'] || homedir();
}

/**
 * @param stackId — when not `nodejs`, keep vercel plugin disabled (OAuth hang).
 *   On nodejs we still disable the Claude vercel *plugin* MCP; Next tools come
 *   from project `nextjs-devtools` stdio export instead.
 */
export function grokUserCompatBlock(
  _stackId?: string | null,
  opts: { includeSession?: boolean; includeMemory?: boolean; includeCli?: boolean } = {}
): string {
  const lines = [
    '# SVS:COMPAT:START — managed by start-vibing-stacks migrate',
    `# svs-version: ${GROK_USER_CONFIG_VERSION}`,
    '# Stop global Claude/Cursor MCP dump + vercel plugin OAuth from hanging Grok.',
    '# skills=false: avoid loading ~/.claude/skills trees (cybersecurity-suite etc.)',
    '# that make session.create take many minutes. Use .grok/skills/ + project agents.',
    '# Flip skills=true only if you need Claude skill parity and accept slow boot.',
    '[compat.claude]',
    'mcps = false',
    'hooks = false',
    'skills = false',
    'agents = true',
    'rules = true',
    '',
    '[compat.cursor]',
    'mcps = false',
    'hooks = false',
    'skills = false',
    'rules = true',
    '',
    '[plugins]',
    '# Claude plugin vercel ships https://mcp.vercel.com (OAuth). Disable for Grok boot.',
    'disabled = ["vercel"]',
  ];
  if (opts.includeCli !== false) {
    lines.push(
      '',
      '[cli]',
      '# Enable Grok leader mode (~/.grok/leader.sock) so svs-peers can actively wake idle Grok sessions.',
      'use_leader = true'
    );
  }
  if (opts.includeSession !== false) {
    lines.push(
      '',
      '[session]',
      '# Trigger auto-compact at 75% (default 85%) to reduce context rot in long sessions.',
      'auto_compact_threshold_percent = 75'
    );
  }
  if (opts.includeMemory !== false) {
    lines.push(
      '',
      '[memory]',
      '# Enable Grok cross-session memory alongside SVS .claude/brain/ continuity.',
      'enabled = true'
    );
  }
  lines.push('# SVS:COMPAT:END', '');
  return lines.join('\n');
}

export function grokUserConfigNeedsUpdate(): boolean {
  const path = join(homeDir(), '.grok', 'config.toml');
  if (!existsSync(path)) return true;
  try {
    const raw = readFileSync(path, 'utf8');
    if (!COMPAT_BLOCK_RE.test(raw)) return true;
    if (!raw.includes(`svs-version: ${GROK_USER_CONFIG_VERSION}`)) return true;
    // Orphan compat tables before/outside SVS markers (skills=true duplicates)
    const without = raw.replace(COMPAT_BLOCK_RE, '');
    if (/\[compat\.(?:claude|cursor)\]/.test(without)) return true;
    return false;
  } catch {
    return true;
  }
}

/**
 * Remove orphan `[compat.*]` / duplicate `[plugins] disabled` that sit *outside*
 * the SVS:COMPAT markers (older manual edits). Keeps marketplace/ui/models intact.
 */
function stripOrphanCompatSections(toml: string): string {
  let out = toml.replace(COMPAT_BLOCK_RE, '\n__SVS_COMPAT_PLACEHOLDER__\n');
  // Drop bare compat.claude / compat.cursor tables (until next [section] or EOF)
  out = out.replace(
    /\n\[compat\.(?:claude|cursor)\]\n(?:[^\[]|\n)*?(?=\n\[|\n*$)/g,
    '\n'
  );
  // Drop bare [plugins] that only set disabled = [...] (SVS owns that)
  out = out.replace(
    /\n\[plugins\]\n(?:#.*\n)*disabled\s*=\s*\[[^\]]*\]\s*\n?/g,
    '\n'
  );
  return out.replace(/\n{3,}/g, '\n\n');
}

/**
 * Ensure an existing user `[cli]` table (outside SVS:COMPAT) enables `use_leader = true`
 * for active `svs-peers` wake-up, without duplicating `[cli]` or overwriting an explicit
 * user opt-out (`use_leader = false`).
 */
export function ensureCliUseLeader(toml: string): string {
  const eol = toml.includes('\r\n') ? '\r\n' : '\n';
  const lines = toml.split(/\r?\n/);
  const start = lines.findIndex((l) => /^\[cli\][ \t]*$/.test(l));
  if (start < 0) return toml;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*\[/.test(lines[i] ?? '')) {
      end = i;
      break;
    }
  }
  const section = lines.slice(start + 1, end);
  if (section.some((l) => /^\s*use_leader\s*=/.test(l))) {
    return toml;
  }
  // Insert right after the last non-blank line inside `[cli]` (keeping blank separator lines before next table).
  let insertAt = end;
  while (insertAt > start + 1 && (lines[insertAt - 1] ?? '').trim() === '') {
    insertAt -= 1;
  }
  lines.splice(insertAt, 0, 'use_leader = true');
  return lines.join(eol);
}

export function exportGrokUserConfig(
  opts: { force?: boolean; stack?: string | null } = {}
): GrokUserConfigResult {
  const path = join(homeDir(), '.grok', 'config.toml');
  const need = opts.force || grokUserConfigNeedsUpdate();
  if (!need) {
    return {
      written: false,
      version: GROK_USER_CONFIG_VERSION,
      path,
      skippedReason: 'Grok user compat current',
    };
  }

  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path)) {
    const block = grokUserCompatBlock(opts.stack);
    writeFileSync(
      path,
      [
        '# Grok user config — SVS compat block managed by start-vibing-stacks',
        '',
        block,
      ].join('\n')
    );
    return { written: true, version: GROK_USER_CONFIG_VERSION, path };
  }

  let existing = readFileSync(path, 'utf8');
  existing = stripOrphanCompatSections(existing);
  // Never emit duplicate [cli], [session], or [memory] tables if the user already has them outside SVS:COMPAT.
  const outside = existing.replace(COMPAT_BLOCK_RE, '').replace('__SVS_COMPAT_PLACEHOLDER__', '');
  const hasCliOutside = /^\[cli\]\s*$/m.test(outside);
  if (hasCliOutside) {
    existing = ensureCliUseLeader(existing);
  }
  const block = grokUserCompatBlock(opts.stack, {
    includeCli: !hasCliOutside,
    includeSession: !/^\[session\]/m.test(outside),
    includeMemory: !/^\[memory\]/m.test(outside),
  });
  if (existing.includes('__SVS_COMPAT_PLACEHOLDER__')) {
    writeFileSync(
      path,
      existing.replace('__SVS_COMPAT_PLACEHOLDER__', block.trimEnd())
    );
  } else if (COMPAT_BLOCK_RE.test(existing)) {
    writeFileSync(path, existing.replace(COMPAT_BLOCK_RE, block.trimEnd() + '\n'));
  } else {
    writeFileSync(path, existing.replace(/\s*$/, '\n\n') + block);
  }
  return { written: true, version: GROK_USER_CONFIG_VERSION, path };
}
