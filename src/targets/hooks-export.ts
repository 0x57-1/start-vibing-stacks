/**
 * Phase 7: export Claude hooks → Kimi ([[hooks]]), Grok (.grok/hooks/svs.json),
 * Codex CLI (.codex/hooks.json), and Cursor (.cursor/hooks.json)
 * via shared svs-bridge.mjs (stdin/stdout normalization).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';

export const HOOKS_EXPORT_VERSION = '2.2.0';
export const GROK_HOOKS_REL = '.grok/hooks/svs.json';
export const CODEX_HOOKS_REL = '.codex/hooks.json';
export const CURSOR_HOOKS_REL = '.cursor/hooks.json';

const KIMI_HOOKS_BLOCK_RE = /# SVS:HOOKS:START[\s\S]*?# SVS:HOOKS:END\n?/;
const GROK_COMPAT_BLOCK_RE = /# SVS:COMPAT:START[\s\S]*?# SVS:COMPAT:END\n?/;

/** Edit-class tools across Claude / Kimi / Grok / Codex / Cursor naming. */
const EDIT_MATCHER =
  'Edit|Write|MultiEdit|NotebookEdit|WriteFile|StrReplaceFile|StrReplace|EditFile|DeleteFile|apply_patch|search_replace|write_file|edit_file|write';

const CODEX_EDIT_MATCHER = 'apply_patch|Edit|Write';
const CURSOR_EDIT_MATCHER = 'Write|StrReplace|Edit|Delete|NotebookEdit';

interface HookSpec {
  event: string;
  matcher?: string;
  hook: string;
  timeout: number;
}

/** Full set for Kimi [[hooks]]. */
const HOOK_SPECS: HookSpec[] = [
  { event: 'SessionStart', hook: 'session-start', timeout: 15 },
  { event: 'UserPromptSubmit', hook: 'user-prompt-submit', timeout: 15 },
  { event: 'PreToolUse', matcher: EDIT_MATCHER, hook: 'pre-tool-use', timeout: 10 },
  { event: 'PostToolUse', matcher: EDIT_MATCHER, hook: 'post-tool-use', timeout: 10 },
  { event: 'PreCompact', hook: 'pre-compact', timeout: 10 },
  { event: 'PostCompact', hook: 'post-compact', timeout: 10 },
  // Grok Build 1.0 defaults Stop gates to 600s; 90s covers validate + hint I/O.
  { event: 'Stop', hook: 'stop-validator', timeout: 90 },
  { event: 'SessionEnd', hook: 'stop-validator', timeout: 15 },
];

/**
 * Grok native `.grok/hooks/svs.json` — shared `.claude/state` + brain parity.
 * PreCompact/PostCompact stamp brain + arm one-shot UserPromptSubmit restore.
 * Keep compat.claude.hooks=false so hooks do not double-fire.
 * Grok 1.0: Stop supports decision:block (max 8 continuations/turn); trust via
 * `/hooks-trust` or `grok --trust`.
 */
const SPAWN_MATCHER = 'spawn_subagent|Task';

const GROK_HOOK_SPECS: HookSpec[] = [
  { event: 'SessionStart', hook: 'session-start', timeout: 15 },
  { event: 'UserPromptSubmit', hook: 'user-prompt-submit', timeout: 15 },
  { event: 'PreToolUse', matcher: EDIT_MATCHER, hook: 'pre-tool-use', timeout: 10 },
  { event: 'PreToolUse', matcher: SPAWN_MATCHER, hook: 'grok-spawn-pin', timeout: 10 },
  { event: 'PostToolUse', matcher: EDIT_MATCHER, hook: 'post-tool-use', timeout: 10 },
  { event: 'PreCompact', hook: 'pre-compact', timeout: 10 },
  { event: 'PostCompact', hook: 'post-compact', timeout: 10 },
  { event: 'Stop', hook: 'stop-validator', timeout: 90 },
  { event: 'SessionEnd', hook: 'stop-validator', timeout: 15 },
];

const CODEX_HOOK_SPECS: HookSpec[] = [
  { event: 'SessionStart', hook: 'session-start', timeout: 15 },
  { event: 'UserPromptSubmit', hook: 'user-prompt-submit', timeout: 15 },
  { event: 'PreToolUse', matcher: CODEX_EDIT_MATCHER, hook: 'pre-tool-use', timeout: 10 },
  { event: 'PostToolUse', matcher: CODEX_EDIT_MATCHER, hook: 'post-tool-use', timeout: 10 },
  { event: 'PreCompact', hook: 'pre-compact', timeout: 10 },
  { event: 'PostCompact', hook: 'post-compact', timeout: 10 },
  { event: 'Stop', hook: 'stop-validator', timeout: 90 },
  { event: 'SessionEnd', hook: 'stop-validator', timeout: 15 },
];

export interface HooksExportResult {
  kimiLocalUpdated: boolean;
  kimiUserUpdated: boolean;
  grokHooksWritten: boolean;
  grokCompatUpdated: boolean;
  codexHooksWritten: boolean;
  cursorHooksWritten: boolean;
  version: string;
  skippedReason?: string;
}

function bridgeCmd(target: 'kimi' | 'grok' | 'codex' | 'cursor', hook: string): string {
  // All CLIs run project hook commands with cwd = project root.
  return `node .claude/hooks/svs-bridge.mjs ${target} ${hook}`;
}

function kimiHooksTomlBlock(): string {
  const lines = [
    '# SVS:HOOKS:START — managed by start-vibing-stacks migrate',
    `# svs-version: ${HOOKS_EXPORT_VERSION}`,
    '# Bridge → .claude/hooks/*.ts (fail-open). Prefer also in ~/.kimi-code/config.toml',
    '# (Kimi loads [[hooks]] from user config; local.toml is best-effort merge).',
  ];
  for (const h of HOOK_SPECS) {
    lines.push('[[hooks]]');
    lines.push(`event = ${JSON.stringify(h.event)}`);
    if (h.matcher) lines.push(`matcher = ${JSON.stringify(h.matcher)}`);
    lines.push(`command = ${JSON.stringify(bridgeCmd('kimi', h.hook))}`);
    lines.push(`timeout = ${h.timeout}`);
    lines.push('');
  }
  lines.push('# SVS:HOOKS:END');
  lines.push('');
  return lines.join('\n');
}

function grokHooksJson(): string {
  const hooks: Record<string, Array<{ matcher?: string; hooks: Array<Record<string, unknown>> }>> =
    {};

  for (const h of GROK_HOOK_SPECS) {
    if (!hooks[h.event]) hooks[h.event] = [];
    const entry: { matcher?: string; hooks: Array<Record<string, unknown>> } = {
      hooks: [
        {
          type: 'command',
          command: bridgeCmd('grok', h.hook),
          timeout: h.timeout,
        },
      ],
    };
    if (h.matcher) entry.matcher = h.matcher;
    const existing = hooks[h.event]!.find((b) => (b.matcher || '') === (h.matcher || ''));
    if (existing) {
      existing.hooks.push(entry.hooks[0]!);
    } else {
      hooks[h.event]!.push(entry);
    }
  }

  return (
    JSON.stringify(
      {
        _svs: {
          version: HOOKS_EXPORT_VERSION,
          note: 'SVS bridge → Claude hooks. Command uses project-cwd path (.claude/hooks/svs-bridge.mjs). Trust: /hooks-trust. User [compat.claude] hooks=false via migrate.',
        },
        hooks,
      },
      null,
      2
    ) + '\n'
  );
}

function codexHooksJson(): string {
  const hooks: Record<string, Array<{ matcher?: string; hooks: Array<Record<string, unknown>> }>> =
    {};

  for (const h of CODEX_HOOK_SPECS) {
    if (!hooks[h.event]) hooks[h.event] = [];
    const entry: { matcher?: string; hooks: Array<Record<string, unknown>> } = {
      hooks: [
        {
          type: 'command',
          command: bridgeCmd('codex', h.hook),
          timeout: h.timeout,
        },
      ],
    };
    if (h.matcher) entry.matcher = h.matcher;
    const existing = hooks[h.event]!.find((b) => (b.matcher || '') === (h.matcher || ''));
    if (existing) {
      existing.hooks.push(entry.hooks[0]!);
    } else {
      hooks[h.event]!.push(entry);
    }
  }

  return (
    JSON.stringify(
      {
        description: `SVS multi-instance & workflow bridge (svs-version ${HOOKS_EXPORT_VERSION}). Review & trust via /hooks in Codex CLI.`,
        _svs: { version: HOOKS_EXPORT_VERSION },
        hooks,
      },
      null,
      2
    ) + '\n'
  );
}

interface CursorHookItem {
  command: string;
  matcher?: string;
  timeout?: number;
}

function cursorSvsHookEntries(): Record<string, CursorHookItem[]> {
  return {
    sessionStart: [{ command: bridgeCmd('cursor', 'session-start'), timeout: 15 }],
    beforeSubmitPrompt: [{ command: bridgeCmd('cursor', 'user-prompt-submit'), timeout: 15 }],
    preToolUse: [
      {
        command: bridgeCmd('cursor', 'pre-tool-use'),
        matcher: CURSOR_EDIT_MATCHER,
        timeout: 10,
      },
    ],
    // Unscoped matcher so queued peer inbox messages & post-compact restore deliver on
    // the very first tool call (Read/Shell/Grep/Edit/MCP) via `additional_context` —
    // Cursor's `beforeSubmitPrompt` and `afterFileEdit` cannot inject agent context.
    // Non-edit calls with no pending inbox/restore short-circuit in svs-bridge.mjs (~1ms).
    postToolUse: [{ command: bridgeCmd('cursor', 'post-tool-use'), timeout: 10 }],
    postToolUseFailure: [{ command: bridgeCmd('cursor', 'post-tool-use'), timeout: 10 }],
    afterFileEdit: [{ command: bridgeCmd('cursor', 'post-tool-use'), timeout: 10 }],
    preCompact: [{ command: bridgeCmd('cursor', 'pre-compact'), timeout: 10 }],
    sessionEnd: [{ command: bridgeCmd('cursor', 'stop-validator'), timeout: 15 }],
  };
}

/**
 * Merge SVS bridge hooks into `.cursor/hooks.json` without wiping unrelated user hooks.
 */
export function buildCursorHooksJson(existingRaw?: string | null): string {
  let existingHooks: Record<string, unknown[]> = {};
  if (existingRaw) {
    try {
      const parsed = JSON.parse(existingRaw) as { hooks?: Record<string, unknown[]> };
      if (parsed?.hooks && typeof parsed.hooks === 'object' && !Array.isArray(parsed.hooks)) {
        existingHooks = { ...parsed.hooks };
      }
    } catch {
      /* ignore corrupt existing file */
    }
  }

  const svsEntries = cursorSvsHookEntries();
  const mergedHooks: Record<string, unknown[]> = {};

  for (const [ev, list] of Object.entries(existingHooks)) {
    if (!Array.isArray(list)) continue;
    const kept = list.filter((item) => {
      const cmd = (item as { command?: unknown })?.command;
      return !(typeof cmd === 'string' && cmd.includes('svs-bridge.mjs'));
    });
    if (kept.length > 0) mergedHooks[ev] = kept;
  }

  for (const [ev, entries] of Object.entries(svsEntries)) {
    mergedHooks[ev] = [...(mergedHooks[ev] || []), ...entries];
  }

  return (
    JSON.stringify(
      {
        version: 1,
        _svs: { version: HOOKS_EXPORT_VERSION },
        hooks: mergedHooks,
      },
      null,
      2
    ) + '\n'
  );
}

export function hooksExportNeedsUpdate(projectDir: string): {
  kimiMissing: boolean;
  grokMissing: boolean;
  codexMissing: boolean;
  cursorMissing: boolean;
  outdated: boolean;
} {
  const localPath = join(projectDir, '.kimi-code', 'local.toml');
  let kimiMissing = true;
  let outdated = false;
  if (existsSync(localPath)) {
    const raw = readFileSync(localPath, 'utf8');
    kimiMissing = !KIMI_HOOKS_BLOCK_RE.test(raw);
    if (!kimiMissing && !raw.includes(`svs-version: ${HOOKS_EXPORT_VERSION}`)) {
      // version comment may be in HOOKS or KIMI block — check hooks section
      const m = raw.match(KIMI_HOOKS_BLOCK_RE);
      if (m && !m[0].includes(`svs-version: ${HOOKS_EXPORT_VERSION}`)) outdated = true;
    }
  }

  const grokPath = join(projectDir, GROK_HOOKS_REL);
  const grokMissing = !existsSync(grokPath);
  if (!grokMissing) {
    try {
      const j = JSON.parse(readFileSync(grokPath, 'utf8'));
      if (j?._svs?.version !== HOOKS_EXPORT_VERSION) outdated = true;
    } catch {
      outdated = true;
    }
  }

  const codexPath = join(projectDir, CODEX_HOOKS_REL);
  const codexMissing = !existsSync(codexPath);
  if (!codexMissing) {
    try {
      const j = JSON.parse(readFileSync(codexPath, 'utf8'));
      if (j?._svs?.version !== HOOKS_EXPORT_VERSION) outdated = true;
    } catch {
      outdated = true;
    }
  }

  const cursorPath = join(projectDir, CURSOR_HOOKS_REL);
  const cursorMissing = !existsSync(cursorPath);
  if (!cursorMissing) {
    try {
      const j = JSON.parse(readFileSync(cursorPath, 'utf8'));
      if (j?._svs?.version !== HOOKS_EXPORT_VERSION) outdated = true;
    } catch {
      outdated = true;
    }
  }

  // Illegal project [compat.claude] — strip on next export
  const grokConfig = join(projectDir, '.grok', 'config.toml');
  if (existsSync(grokConfig) && GROK_COMPAT_BLOCK_RE.test(readFileSync(grokConfig, 'utf8'))) {
    outdated = true;
  }

  const bridge = join(projectDir, '.claude', 'hooks', 'svs-bridge.mjs');
  if (!existsSync(bridge)) {
    return {
      kimiMissing: true,
      grokMissing: true,
      codexMissing: true,
      cursorMissing: true,
      outdated: true,
    };
  }

  return { kimiMissing, grokMissing, codexMissing, cursorMissing, outdated };
}

function upsertTomlBlock(
  path: string,
  block: string,
  re: RegExp,
  header: string[],
  force: boolean
): boolean {
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path)) {
    writeFileSync(path, [...header, '', block].join('\n'));
    return true;
  }
  const existing = readFileSync(path, 'utf8');
  if (re.test(existing)) {
    const m = existing.match(re);
    if (!force && m?.[0]?.includes(`svs-version: ${HOOKS_EXPORT_VERSION}`)) return false;
    writeFileSync(path, existing.replace(re, block.trimEnd() + '\n'));
    return true;
  }
  writeFileSync(path, existing.replace(/\s*$/, '\n\n') + block);
  return true;
}

/** Patch project .kimi-code/local.toml with [[hooks]] (best-effort). */
export function exportKimiHooksLocal(projectDir: string, opts: { force?: boolean } = {}): boolean {
  return upsertTomlBlock(
    join(projectDir, '.kimi-code', 'local.toml'),
    kimiHooksTomlBlock(),
    KIMI_HOOKS_BLOCK_RE,
    [
      '# Kimi Code project-local config (gitignored — absolute paths)',
      '# Created by start-vibing-stacks.',
    ],
    opts.force === true
  );
}

/**
 * Patch ~/.kimi-code/config.toml — official place for [[hooks]] and [loop_control].
 * Commands are project-relative (cwd = session project), so one block serves all SVS projects.
 * Also seeds `[loop_control]` compaction thresholds (`reserved_context_size = 64000`,
 * `compaction_max_attempts = 5`) when the user has not defined `[loop_control]` yet.
 */
export function exportKimiHooksUser(opts: { force?: boolean } = {}): boolean {
  const home = process.env['HOME'] || process.env['USERPROFILE'] || homedir();
  if (!home) return false;
  const configPath = join(home, '.kimi-code', 'config.toml');
  const hooksChanged = upsertTomlBlock(
    configPath,
    kimiHooksTomlBlock(),
    KIMI_HOOKS_BLOCK_RE,
    ['# Kimi Code user config — SVS hooks block managed by start-vibing-stacks'],
    opts.force === true
  );

  // Seed [loop_control] compaction headroom only if the user has not configured it yet.
  let loopAdded = false;
  try {
    const raw = readFileSync(configPath, 'utf8');
    if (!/^\[loop_control\]/m.test(raw)) {
      const loopBlock = [
        '# SVS:KIMI-COMPACT — long-session auto-compaction headroom (edit freely)',
        '[loop_control]',
        'reserved_context_size = 64000',
        'compaction_max_attempts = 5',
        '',
      ].join('\n');
      writeFileSync(configPath, raw.replace(/\s*$/, '\n\n') + loopBlock);
      loopAdded = true;
    }
  } catch {
    /* ignore */
  }
  return hooksChanged || loopAdded;
}

export function exportGrokHooks(projectDir: string, opts: { force?: boolean } = {}): {
  hooksWritten: boolean;
  /** True when illegal project [compat.claude] SVS block was stripped. */
  compatUpdated: boolean;
} {
  const hooksPath = join(projectDir, GROK_HOOKS_REL);
  let hooksWritten = false;
  if (
    opts.force ||
    !existsSync(hooksPath) ||
    (() => {
      try {
        return JSON.parse(readFileSync(hooksPath, 'utf8'))?._svs?.version !== HOOKS_EXPORT_VERSION;
      } catch {
        return true;
      }
    })()
  ) {
    mkdirSync(dirname(hooksPath), { recursive: true });
    writeFileSync(hooksPath, grokHooksJson());
    hooksWritten = true;
  }

  // [compat.*] belongs in ~/.grok/config.toml only — strip project pollution.
  let compatUpdated = false;
  const configPath = join(projectDir, '.grok', 'config.toml');
  if (existsSync(configPath)) {
    const existing = readFileSync(configPath, 'utf8');
    if (GROK_COMPAT_BLOCK_RE.test(existing)) {
      writeFileSync(
        configPath,
        existing.replace(GROK_COMPAT_BLOCK_RE, '').replace(/\n{3,}/g, '\n\n')
      );
      compatUpdated = true;
    }
  }

  return { hooksWritten, compatUpdated };
}

export function exportCodexHooks(projectDir: string, opts: { force?: boolean } = {}): boolean {
  const hooksPath = join(projectDir, CODEX_HOOKS_REL);
  const needs =
    opts.force ||
    !existsSync(hooksPath) ||
    (() => {
      try {
        return JSON.parse(readFileSync(hooksPath, 'utf8'))?._svs?.version !== HOOKS_EXPORT_VERSION;
      } catch {
        return true;
      }
    })();
  if (!needs) return false;
  mkdirSync(dirname(hooksPath), { recursive: true });
  writeFileSync(hooksPath, codexHooksJson());
  return true;
}

export function exportCursorHooks(projectDir: string, opts: { force?: boolean } = {}): boolean {
  const hooksPath = join(projectDir, CURSOR_HOOKS_REL);
  const existingRaw = existsSync(hooksPath) ? readFileSync(hooksPath, 'utf8') : null;
  const needs =
    opts.force ||
    !existingRaw ||
    (() => {
      try {
        return JSON.parse(existingRaw)?._svs?.version !== HOOKS_EXPORT_VERSION;
      } catch {
        return true;
      }
    })();
  if (!needs) return false;
  mkdirSync(dirname(hooksPath), { recursive: true });
  writeFileSync(hooksPath, buildCursorHooksJson(existingRaw));
  return true;
}

export function exportHooksToTargets(
  projectDir: string,
  opts: { force?: boolean; targets?: Array<'kimi' | 'grok' | 'codex' | 'cursor'> } = {}
): HooksExportResult {
  const targets = opts.targets ?? ['kimi', 'grok', 'codex', 'cursor'];
  let kimiLocalUpdated = false;
  let kimiUserUpdated = false;
  let grokHooksWritten = false;
  let grokCompatUpdated = false;
  let codexHooksWritten = false;
  let cursorHooksWritten = false;

  if (targets.includes('kimi')) {
    kimiLocalUpdated = exportKimiHooksLocal(projectDir, { force: opts.force });
    kimiUserUpdated = exportKimiHooksUser({ force: opts.force });
  }
  if (targets.includes('grok')) {
    const g = exportGrokHooks(projectDir, { force: opts.force });
    grokHooksWritten = g.hooksWritten;
    grokCompatUpdated = g.compatUpdated;
  }
  if (targets.includes('codex')) {
    codexHooksWritten = exportCodexHooks(projectDir, { force: opts.force });
  }
  if (targets.includes('cursor')) {
    cursorHooksWritten = exportCursorHooks(projectDir, { force: opts.force });
  }

  const any =
    kimiLocalUpdated ||
    kimiUserUpdated ||
    grokHooksWritten ||
    grokCompatUpdated ||
    codexHooksWritten ||
    cursorHooksWritten;
  return {
    kimiLocalUpdated,
    kimiUserUpdated,
    grokHooksWritten,
    grokCompatUpdated,
    codexHooksWritten,
    cursorHooksWritten,
    version: HOOKS_EXPORT_VERSION,
    skippedReason: any ? undefined : 'Hooks export current',
  };
}
