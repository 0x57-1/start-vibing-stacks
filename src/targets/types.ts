/**
 * Multi-target adapters (Claude / Kimi / Grok / Codex / Cursor) — types.
 */

export type TargetId = 'claude' | 'kimi' | 'grok' | 'codex';

export type MigrateTarget = TargetId | 'cursor' | 'all';

export interface TargetLaunchSpec {
  id: TargetId;
  label: string;
  /** Binary name on PATH */
  bin: string;
  /** Default BypassMode argv (auto-approve without repetitive confirmations) */
  args: string[];
  /** Opt-in safe/confirm argv used when `--safe` or `SVS_BYPASS=0` is set */
  safeArgs: string[];
  /** Short human-readable summary of the active BypassMode flags */
  bypassSummary: string;
}

export interface AgentsMdMeta {
  /** Generator / policy-pack semver (frontmatter svs-version) */
  version: string;
  /** sha256 of generated body (optional diagnostics) */
  hash?: string;
  /** sha256 prefix of CLAUDE.md ## Recent Changes (Phase 5 drift detection) */
  claudeRcHash?: string;
}

export interface TargetManifestEntry {
  enabled: boolean;
  mcpVersion?: string;
  rulesVersion?: string;
}

export interface SvsManifest {
  /** npm package version that last wrote this manifest */
  packageVersion: string;
  updatedAt: string;
  targets: {
    claude: TargetManifestEntry;
    kimi: TargetManifestEntry;
    grok: TargetManifestEntry;
    codex?: TargetManifestEntry;
    cursor?: TargetManifestEntry;
  };
  agentsMd: AgentsMdMeta;
  mcpExport?: { version: string };
  cursorRules?: { version: string };
  agentsSkills?: { version: string };
  kimiLocal?: { version: string };
  grokSkills?: { version: string };
  hooksExport?: { version: string };
  claudeUserConfig?: { version: string };
  grokUserConfig?: { version: string };
  grokAgents?: { version: string };
}

/** Keep ≥ policy-pack svs-version so bundledAgentsMdVersion() does not stale-loop. */
export const AGENTS_MD_GENERATOR_VERSION = '2.12.0';

export const LAUNCH_SPECS: TargetLaunchSpec[] = [
  {
    id: 'claude',
    label: 'Claude Code',
    bin: 'claude',
    // BypassMode — passes both flags so resumed sessions previously in plan/auto also enter bypassPermissions.
    args: ['--dangerously-skip-permissions', '--permission-mode', 'bypassPermissions'],
    safeArgs: ['--permission-mode', 'acceptEdits'],
    bypassSummary: '--dangerously-skip-permissions --permission-mode bypassPermissions',
  },
  {
    id: 'kimi',
    label: 'Kimi Code',
    bin: 'kimi',
    // Kimi 2.8+: `--auto` = Never Ask (true BypassMode parity); `--yolo` = Ask When Needed (safe fallback).
    args: ['--auto'],
    safeArgs: ['--yolo'],
    bypassSummary: '--auto',
  },
  {
    id: 'grok',
    label: 'Grok',
    bin: 'grok',
    // Grok 1.0+: native `--permission-mode bypassPermissions` + `--always-approve --trust`.
    // Also persists ~/.grok/trusted_folders.toml via ensureGrokFolderTrust.
    args: ['--permission-mode', 'bypassPermissions', '--always-approve', '--trust'],
    safeArgs: ['--permission-mode', 'acceptEdits', '--trust'],
    bypassSummary: '--permission-mode bypassPermissions --always-approve --trust',
  },
  {
    id: 'codex',
    label: 'Codex CLI',
    bin: 'codex',
    // Codex CLI 2026: true BypassMode parity with Claude `--dangerously-skip-permissions`
    // + `--dangerously-bypass-hook-trust` so `.codex/hooks.json` runs without prompts.
    // Also persists `[projects."<abs>"] trust_level = "trusted"` in ~/.codex/config.toml.
    args: ['--dangerously-bypass-approvals-and-sandbox', '--dangerously-bypass-hook-trust'],
    safeArgs: ['--sandbox', 'workspace-write', '--ask-for-approval', 'on-request'],
    bypassSummary: '--dangerously-bypass-approvals-and-sandbox --dangerously-bypass-hook-trust',
  },
];

export function parseMigrateTarget(raw: string | undefined | null): MigrateTarget {
  if (!raw) return 'all';
  const v = raw.trim().toLowerCase();
  if (
    v === 'all' ||
    v === 'claude' ||
    v === 'kimi' ||
    v === 'grok' ||
    v === 'codex' ||
    v === 'cursor'
  ) {
    return v;
  }
  return 'all';
}
