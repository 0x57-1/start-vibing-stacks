/**
 * Always-on Claude memory_files vs. on-demand conditional memories.
 *
 * CRITICAL_MEMORY_FILES stay lean (~11 shared files ≈ 24 KB + stack memory)
 * so Claude boots well inside the 64 KB aggregate budget instead of loading
 * bloated context on every turn.
 *
 * CONDITIONAL_MEMORY_FILES are copied to `.claude/memories/` on disk,
 * NOT auto-loaded at boot, and injected on demand by `prompt-router.ts`
 * (Claude/Grok/Kimi) and `svs-memory-index` (Grok/Kimi).
 *
 * setup.ts and migrate.ts patchSettings MUST use these helpers.
 */

/** Always-on critical shared memories (~24 KB total). */
export const CRITICAL_MEMORY_FILES = [
  '.claude/CLAUDE.md',
  'CLAUDE.md',
  '.claude/memories/verify-before-claim.md',
  '.claude/memories/execute-ship-ops.md',
  '.claude/memories/multi-instance-main-only.md',
  '.claude/memories/claude-cross-session-messaging.md',
  '.claude/memories/quality-gate-before-push.md',
  '.claude/memories/post-push-ci-verification.md',
  '.claude/memories/session-speed.md',
  '.claude/memories/model-split.md',
  '.claude/memories/memory-optimization.md',
  '.claude/memories/claude-permission-modes.md',
  '.claude/memories/autonomous-planning.md',
  '.claude/memories/security-contextual-calibration.md',
  '.claude/memories/project-design-system.md',
  '.claude/memories/skill-authoring-sync.md',
] as const;

/**
 * On-demand universal engineering memories: kept in `.claude/memories/` on disk,
 * NOT auto-loaded at session boot. Loaded punctually via `prompt-router.ts` /
 * `svs-memory-index`. `migrate --apply` prunes these from legacy `settings.json#memory_files`.
 */
export const CONDITIONAL_MEMORY_FILES = [
  '.claude/memories/defensive-security-review.md',
  '.claude/memories/passive-public-security-posture.md',
  '.claude/memories/authorized-security-assessment.md',
  '.claude/memories/cursor-ide-edit-sync.md',
  '.claude/memories/multi-target-mcp-discovery.md',
  '.claude/memories/react-theme-parity.md',
  '.claude/memories/cdn-asset-deploy-verify.md',
  '.claude/memories/oauth-integration-preflight.md',
] as const;

/** Back-compat alias (kept for any external import). */
export const SHARED_MEMORY_FILES = CRITICAL_MEMORY_FILES;

/** Retired files removed from disk and settings.json by `migrate --apply`. */
export const RETIRED_REL_PATHS = [
  '.claude/memories/supermemory-local.md',
  '.claude/skills/supermemory-local',
  '.grok/skills/supermemory-local',
  '.kimi-code/skills/supermemory-local',
  '.claude/hooks/jev-judge.ts',
  '.claude/state/jev-stats.json',
  '.claude/agents/knowledge-rag-eval.md',
  '.claude/agents/long-session-consistency.md',
  '.grok/agents/knowledge-rag-eval.md',
  '.grok/agents/long-session-consistency.md',
  '.kimi-code/agents/knowledge-rag-eval.md',
  '.kimi-code/agents/long-session-consistency.md',
] as const;

/** Web React tokens — loaded on demand by prompt-router.ts. */
export const WEB_THEME_MEMORY = '.claude/memories/react-theme-parity.md';

/** Layout standard. Dropped when the project has no web UI. */
export const DESIGN_SYSTEM_MEMORY = '.claude/memories/project-design-system.md';

/** Copied from `stacks/{id}/memories/` and auto-loaded only on that stack. */
export const STACK_MEMORY_FILES: Record<string, readonly string[]> = {
  php: ['.claude/memories/laravel-page-layout.md'],
  python: ['.claude/memories/python-automation.md'],
  rust: ['.claude/memories/rust-native.md'],
  macos: ['.claude/memories/macos-native.md'],
  ios: ['.claude/memories/ios-native.md'],
  android: ['.claude/memories/android-native.md'],
  'react-native': [
    '.claude/memories/react-native-authorization.md',
    '.claude/memories/expo-router-modules.md',
    '.claude/memories/mobile-secure-coding.md',
    '.claude/memories/react-native-theme.md',
  ],
};

/**
 * Resolve the lean `context.memory_files` array for a project.
 * Only critical shared memories + the active stack's memories are auto-loaded.
 */
export function memoryFilesForStack(
  stackId?: string | null,
  frontendOrOpts: string | null | { hasWebUi?: boolean } = {}
): string[] {
  const hasWebUi =
    typeof frontendOrOpts === 'string'
      ? frontendOrOpts !== 'none' && frontendOrOpts !== 'ratatui' && frontendOrOpts !== 'native'
      : frontendOrOpts === null
        ? true
        : frontendOrOpts.hasWebUi !== false;
  const dropWeb =
    !hasWebUi ||
    stackId === 'react-native' ||
    stackId === 'macos' ||
    stackId === 'ios' ||
    stackId === 'android';
  const base = CRITICAL_MEMORY_FILES.filter((m) => !(dropWeb && m === DESIGN_SYSTEM_MEMORY));
  const extra = stackId && STACK_MEMORY_FILES[stackId] ? STACK_MEMORY_FILES[stackId]! : [];
  return [...base, ...extra];
}

/**
 * Memory paths that belong to OTHER stacks and must be pruned from settings.json.
 */
export function otherStackMemories(stackId?: string | null): string[] {
  const out: string[] = [];
  for (const [k, list] of Object.entries(STACK_MEMORY_FILES)) {
    if (k !== stackId) out.push(...list);
  }
  return out;
}
