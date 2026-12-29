/**
 * `svs doctor` / `svs check` — fast offline health & CI drift validator.
 *
 * Checks:
 *   1. Project setup & svs-manifest package freshness
 *   2. CLAUDE.md / AGENTS.md size budgets (≤ 20 KB warn, > 40 KB error) & Recent Changes sync
 *   3. Skills conformance (`agentskills.io` frontmatter + ≤ 20 KB budget) across Claude/.agents/Grok/Kimi
 *   4. Cross-CLI hooks & target parity (.agents/skills, .codex/hooks.json, .cursor/hooks.json, …)
 *   5. MCP side-car schema validation (catches Cursor `${VAR}`/type/npx/mysql traps + JSON validity)
 *   6. Multi-instance bus health (`.claude/state/` JSON/JSONL integrity)
 *   7. Lockfile / manifest CVE floor check (Dec 2026 security watchlist)
 */

import chalk from 'chalk';
import * as semver from 'semver';
import { spawnSync } from 'child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'fs';
import { homedir } from 'os';
import { dirname, join, relative } from 'path';
import {
  agentsMdNeedsUpdate,
  agentsSkillsNeedsUpdate,
  bundledAgentsMdVersion,
  bundledPackageVersion,
  cursorRulesNeedsUpdate,
  DESIGN_SYSTEM_MIRROR_RELS,
  DESIGN_SYSTEM_SKILL_REL,
  hasFrontendLayout,
  hooksExportNeedsUpdate,
  isBinaryOnPath,
  isMysqlMcp,
  isMysqlMissingEnv,
  mcpExportNeedsUpdate,
  packageManifestNeedsUpdate,
  readClaudeCrossSessionInbound,
  recentChangesDrifted,
  SVS_PEERS_MCP_ID,
} from './targets/index.js';
import {
  CARGO_SECURITY_FLOORS,
  evaluateVersionAgainstRule,
  JS_SECURITY_FLOORS,
  PHP_SECURITY_FLOORS,
  PY_SECURITY_FLOORS,
} from './security-floors.js';

export type CheckSeverity = 'ok' | 'warn' | 'fail';

export interface DoctorCheck {
  id: string;
  category: string;
  severity: CheckSeverity;
  message: string;
  fix?: string;
}

export interface DoctorReport {
  projectDir: string;
  ok: boolean;
  counts: { ok: number; warn: number; fail: number };
  checks: DoctorCheck[];
}

export interface WakeCheckOverrides {
  homeDir?: string;
  env?: Record<string, string | undefined>;
  probeBinary?: (bin: string) => boolean;
  runCommand?: (bin: string, args: string[]) => { status: number | null; stdout: string; stderr: string };
}

export interface DoctorOptions {
  strict?: boolean;
  json?: boolean;
  ci?: boolean;
  /** Run passive active-peer wake-up channel diagnostics across all 5 harnesses. */
  wake?: boolean;
  /** Internal test overrides for deterministic offline wake diagnostics. */
  wakeOverrides?: WakeCheckOverrides;
}

const CLAUDE_MD_WARN_BYTES = 20_480;
const CLAUDE_MD_FAIL_BYTES = 40_000;
const SKILL_MD_WARN_BYTES = 20_480;

const CURSOR_BUILTIN_VARS = new Set([
  'workspaceFolder',
  'workspaceFolderBasename',
  'userHome',
  'pathSeparator',
  '/',
]);

function isSvsSourceRepository(projectDir: string): boolean {
  const packagePath = join(projectDir, 'package.json');
  if (!existsSync(packagePath)) return false;
  try {
    const pkg = JSON.parse(readFileSync(packagePath, 'utf8')) as { name?: string };
    return (
      pkg.name === 'start-vibing-stacks' &&
      existsSync(join(projectDir, 'src', 'index.ts')) &&
      existsSync(join(projectDir, 'stacks', '_shared'))
    );
  } catch {
    return false;
  }
}

function listRecursiveFiles(dir: string, fileName: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listRecursiveFiles(path, fileName));
    else if (entry.name === fileName) out.push(path);
  }
  return out;
}

function listRecursiveMatchingFiles(
  dir: string,
  matches: (fileName: string, filePath: string) => boolean,
): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listRecursiveMatchingFiles(path, matches));
    else if (matches(entry.name, path)) out.push(path);
  }
  return out;
}

function checkSourceRepository(projectDir: string): DoctorCheck[] {
  const checks: DoctorCheck[] = [
    {
      id: 'source.repository',
      category: 'Source',
      severity: 'ok',
      message: 'start-vibing-stacks source repository mode (generated-install checks skipped)',
    },
  ];

  const requiredDocs = ['CLAUDE.md', 'AGENTS.md', 'README.md', 'SECURITY.md', 'CHANGELOG.md'];
  const missingDocs = requiredDocs.filter((name) => !existsSync(join(projectDir, name)));
  checks.push({
    id: 'source.docs',
    category: 'Source',
    severity: missingDocs.length === 0 ? 'ok' : 'fail',
    message:
      missingDocs.length === 0
        ? 'Source documentation set present'
        : `Missing source documentation: ${missingDocs.join(', ')}`,
  });

  const claudePath = join(projectDir, 'CLAUDE.md');
  if (existsSync(claudePath)) {
    const text = readFileSync(claudePath, 'utf8');
    const bytes = Buffer.byteLength(text, 'utf8');
    const recentCount = (text.match(/^### \d{4}-\d{2}-\d{2} ·/gm) ?? []).length;
    checks.push({
      id: 'source.claude-md',
      category: 'Source',
      severity: bytes > CLAUDE_MD_WARN_BYTES || recentCount > 10 ? 'fail' : 'ok',
      message: `CLAUDE.md ${(bytes / 1024).toFixed(1)} KB; ${recentCount} Recent Changes entries`,
      fix:
        bytes > CLAUDE_MD_WARN_BYTES || recentCount > 10
          ? 'Compact CLAUDE.md to ≤20 KB and cap Recent Changes at 10.'
          : undefined,
    });
  }

  try {
    const pkg = JSON.parse(readFileSync(join(projectDir, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
      files?: string[];
    };
    const prepack = pkg.scripts?.prepack ?? '';
    const requiredFiles = ['dist/', 'stacks/', 'templates/', 'README.md', 'SECURITY.md', 'CHANGELOG.md'];
    const missingFiles = requiredFiles.filter((entry) => !pkg.files?.includes(entry));
    const gateReady =
      existsSync(join(projectDir, 'scripts', 'check-npm-package.mjs')) &&
      prepack.includes('check-npm-package.mjs') &&
      missingFiles.length === 0;
    checks.push({
      id: 'source.package-gate',
      category: 'Source',
      severity: gateReady ? 'ok' : 'fail',
      message: gateReady
        ? 'npm pack disclosure gate and explicit package allowlist configured'
        : `npm pack gate incomplete${missingFiles.length ? `; missing files entries: ${missingFiles.join(', ')}` : ''}`,
      fix: 'Wire scripts/check-npm-package.mjs into prepack and keep package.json#files explicit.',
    });
  } catch {
    checks.push({
      id: 'source.package-gate',
      category: 'Source',
      severity: 'fail',
      message: 'package.json is invalid JSON',
    });
  }

  const stackErrors: string[] = [];
  for (const stack of ['php', 'nodejs', 'python', 'rust', 'react-native', 'macos', 'ios', 'android']) {
    const path = join(projectDir, 'stacks', stack, 'stack.json');
    try {
      JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      stackErrors.push(stack);
    }
  }
  checks.push({
    id: 'source.stack-configs',
    category: 'Source',
    severity: stackErrors.length === 0 ? 'ok' : 'fail',
    message:
      stackErrors.length === 0
        ? 'All 8 stack.json files parse'
        : `Invalid stack.json: ${stackErrors.join(', ')}`,
  });

  const skillErrors: string[] = [];
  const skillFiles = listRecursiveFiles(join(projectDir, 'stacks'), 'SKILL.md').filter(
    (path) => !path.replaceAll('\\', '/').includes('/upstream/'),
  );
  for (const path of skillFiles) {
    const text = readFileSync(path, 'utf8');
    const frontmatter = /^---\s*\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
    if (
      !/^name:/m.test(frontmatter) ||
      !/^description:/m.test(frontmatter) ||
      !/^version:/m.test(frontmatter)
    ) {
      skillErrors.push(relative(projectDir, path).replaceAll('\\', '/'));
    }
  }
  checks.push({
    id: 'source.skills',
    category: 'Source',
    severity: skillErrors.length === 0 ? 'ok' : 'fail',
    message:
      skillErrors.length === 0
        ? `${skillFiles.length} bundled skills have name/description/version frontmatter`
        : `${skillErrors.length} bundled skills have invalid frontmatter: ${skillErrors.slice(0, 3).join(', ')}`,
  });

  return checks;
}

function checkSetupAndManifest(projectDir: string): DoctorCheck[] {
  const checks: DoctorCheck[] = [];
  const activeCfg = join(projectDir, '.claude', 'config', 'active-project.json');
  if (!existsSync(activeCfg)) {
    checks.push({
      id: 'setup.active-project',
      category: 'Setup',
      severity: 'warn',
      message: 'No .claude/config/active-project.json (project not initialized with SVS)',
      fix: 'Run `npx start-vibing-stacks` to configure this project.',
    });
  } else {
    try {
      const cfg = JSON.parse(readFileSync(activeCfg, 'utf8')) as { stack?: string; frontend?: string };
      checks.push({
        id: 'setup.active-project',
        category: 'Setup',
        severity: 'ok',
        message: `Active stack: ${cfg.stack || 'unknown'}${cfg.frontend ? ` (${cfg.frontend})` : ''}`,
      });
    } catch {
      checks.push({
        id: 'setup.active-project',
        category: 'Setup',
        severity: 'fail',
        message: '.claude/config/active-project.json is invalid JSON',
        fix: 'Re-run `npx start-vibing-stacks --force`.',
      });
    }
  }

  const pkg = packageManifestNeedsUpdate(projectDir);
  const bundled = bundledPackageVersion();
  if (pkg.missing) {
    checks.push({
      id: 'setup.manifest',
      category: 'Setup',
      severity: 'warn',
      message: '.claude/config/svs-manifest.json missing',
      fix: 'Run `npx start-vibing-stacks migrate --apply`.',
    });
  } else if (pkg.outdated) {
    checks.push({
      id: 'setup.manifest',
      category: 'Setup',
      severity: 'warn',
      message: `svs-manifest outdated (${pkg.installedVersion} → ${bundled})`,
      fix: 'Run `npx start-vibing-stacks migrate --apply`.',
    });
  } else {
    checks.push({
      id: 'setup.manifest',
      category: 'Setup',
      severity: 'ok',
      message: `svs-manifest current (v${pkg.installedVersion || bundled})`,
    });
  }
  return checks;
}

function checkClaudeAndAgentsMd(projectDir: string): DoctorCheck[] {
  const checks: DoctorCheck[] = [];
  const claudePath = join(projectDir, 'CLAUDE.md');
  if (!existsSync(claudePath)) {
    checks.push({
      id: 'docs.claude-md',
      category: 'Docs',
      severity: 'fail',
      message: 'CLAUDE.md not found at project root',
      fix: 'Run `npx start-vibing-stacks` to generate CLAUDE.md.',
    });
  } else {
    const content = readFileSync(claudePath, 'utf8');
    const bytes = Buffer.byteLength(content, 'utf8');
    const hasHeading = /^# .+/m.test(content);
    const hasChanges = /^## (Last Change|Recent Changes)/m.test(content);
    const hasStack = /^## Stack/m.test(content);
    const missing = [
      !hasHeading && 'H1 title',
      !hasChanges && '## Recent Changes',
      !hasStack && '## Stack',
    ].filter(Boolean);

    if (missing.length > 0) {
      checks.push({
        id: 'docs.claude-md.sections',
        category: 'Docs',
        severity: 'fail',
        message: `CLAUDE.md missing required sections: ${missing.join(', ')}`,
      });
    } else if (bytes > CLAUDE_MD_FAIL_BYTES) {
      checks.push({
        id: 'docs.claude-md.size',
        category: 'Docs',
        severity: 'fail',
        message: `CLAUDE.md is ${(bytes / 1024).toFixed(1)} KB (hard limit 40 KB)`,
        fix: 'Run claude-md-compactor to bring CLAUDE.md under 20 KB.',
      });
    } else if (bytes > CLAUDE_MD_WARN_BYTES) {
      checks.push({
        id: 'docs.claude-md.size',
        category: 'Docs',
        severity: 'warn',
        message: `CLAUDE.md is ${(bytes / 1024).toFixed(1)} KB (target ≤ 20 KB)`,
        fix: 'Compact CLAUDE.md (drop oldest Recent Changes beyond 10 / offload details).',
      });
    } else {
      checks.push({
        id: 'docs.claude-md',
        category: 'Docs',
        severity: 'ok',
        message: `CLAUDE.md valid (${(bytes / 1024).toFixed(1)} KB)`,
      });
    }
  }

  const ag = agentsMdNeedsUpdate(projectDir, bundledAgentsMdVersion());
  const rcDrift = recentChangesDrifted(projectDir);
  if (ag.missing) {
    checks.push({
      id: 'docs.agents-md',
      category: 'Docs',
      severity: 'warn',
      message: 'AGENTS.md missing at project root (needed by Codex CLI, Cursor, Kimi, Grok)',
      fix: 'Run `npx start-vibing-stacks migrate --apply`.',
    });
  } else if (ag.outdated || rcDrift) {
    checks.push({
      id: 'docs.agents-md',
      category: 'Docs',
      severity: 'warn',
      message: rcDrift
        ? 'AGENTS.md Recent Changes drifted from CLAUDE.md'
        : `AGENTS.md outdated (${ag.installedVersion ?? '?'} → ${bundledAgentsMdVersion()})`,
      fix: 'Run `npx start-vibing-stacks migrate --apply`.',
    });
  } else {
    checks.push({
      id: 'docs.agents-md',
      category: 'Docs',
      severity: 'ok',
      message: `AGENTS.md synced (svs-version ${ag.installedVersion})`,
    });
  }
  return checks;
}

function checkSkillsSpec(projectDir: string): DoctorCheck[] {
  const checks: DoctorCheck[] = [];
  const roots = [
    '.claude/skills',
    '.agents/skills',
    '.grok/skills',
    '.kimi-code/skills',
  ];
  let totalChecked = 0;
  const specErrors: string[] = [];
  const oversized: string[] = [];

  for (const relRoot of roots) {
    const absRoot = join(projectDir, relRoot);
    if (!existsSync(absRoot)) continue;
    let entries;
    try {
      entries = readdirSync(absRoot, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
      if (ent.name === 'preline-moon' || ent.name === 'expo-official') continue;
      const skillMd = join(absRoot, ent.name, 'SKILL.md');
      if (!existsSync(skillMd)) continue;
      totalChecked++;
      try {
        const text = readFileSync(skillMd, 'utf8');
        const bytes = Buffer.byteLength(text, 'utf8');
        if (bytes > SKILL_MD_WARN_BYTES) {
          oversized.push(`${relRoot}/${ent.name}/SKILL.md (${(bytes / 1024).toFixed(1)} KB)`);
        }
        const fm = /^---\s*\r?\n([\s\S]*?)\r?\n---/.exec(text);
        if (!fm) {
          specErrors.push(`${relRoot}/${ent.name}/SKILL.md: missing YAML frontmatter`);
          continue;
        }
        const body = fm[1] ?? '';
        const nameMatch = /^name:\s*["']?([^"'\r\n]+)["']?\s*$/m.exec(body);
        const hasDesc = /^description:/m.test(body);
        if (!nameMatch?.[1]) {
          specErrors.push(`${relRoot}/${ent.name}/SKILL.md: missing frontmatter name`);
        } else if (nameMatch[1].trim() !== ent.name) {
          specErrors.push(
            `${relRoot}/${ent.name}/SKILL.md: frontmatter name "${nameMatch[1].trim()}" ≠ folder "${ent.name}"`
          );
        }
        if (!hasDesc) {
          specErrors.push(`${relRoot}/${ent.name}/SKILL.md: missing frontmatter description`);
        }
      } catch {
        specErrors.push(`${relRoot}/${ent.name}/SKILL.md: unreadable`);
      }
    }
  }

  if (specErrors.length > 0) {
    checks.push({
      id: 'skills.spec',
      category: 'Skills',
      severity: 'fail',
      message: `${specErrors.length} skill(s) violate agentskills.io frontmatter spec: ${specErrors.slice(0, 3).join('; ')}`,
      fix: 'Ensure every SKILL.md has YAML frontmatter with `name:` matching its folder slug and `description:`.',
    });
  } else if (totalChecked > 0) {
    checks.push({
      id: 'skills.spec',
      category: 'Skills',
      severity: 'ok',
      message: `${totalChecked} SKILL.md file(s) conform to agentskills.io frontmatter spec`,
    });
  }

  if (oversized.length > 0) {
    checks.push({
      id: 'skills.size',
      category: 'Skills',
      severity: 'warn',
      message: `${oversized.length} SKILL.md file(s) exceed 20 KB: ${oversized.slice(0, 3).join(', ')}`,
      fix: 'Split long skills into companion reference/ files.',
    });
  }

  return checks;
}

function checkTargetsAndHooks(projectDir: string): DoctorCheck[] {
  const checks: DoctorCheck[] = [];
  const cursorRules = cursorRulesNeedsUpdate(projectDir);
  const agentsSkills = agentsSkillsNeedsUpdate(projectDir);
  const hooks = hooksExportNeedsUpdate(projectDir);
  const mcpNeed = mcpExportNeedsUpdate(projectDir);

  if (cursorRules.missing || cursorRules.outdated) {
    checks.push({
      id: 'targets.cursor-rules',
      category: 'Targets',
      severity: 'warn',
      message: cursorRules.missing
        ? '.cursor/rules/svs-policy.mdc missing'
        : `.cursor/rules/svs-policy.mdc outdated (${cursorRules.installedVersion})`,
      fix: 'Run `npx start-vibing-stacks migrate --target cursor --apply`.',
    });
  } else {
    checks.push({
      id: 'targets.cursor-rules',
      category: 'Targets',
      severity: 'ok',
      message: `.cursor/rules/svs-policy.mdc current (${cursorRules.installedVersion})`,
    });
  }

  if (agentsSkills.nativeMissing || agentsSkills.outdated) {
    checks.push({
      id: 'targets.agents-skills',
      category: 'Targets',
      severity: 'warn',
      message: agentsSkills.nativeMissing
        ? '.agents/skills/ missing (Codex CLI & Cursor native skills)'
        : `.agents/skills/ outdated (+${agentsSkills.curatedMissing} pending)`,
      fix: 'Run `npx start-vibing-stacks migrate --apply`.',
    });
  } else {
    checks.push({
      id: 'targets.agents-skills',
      category: 'Targets',
      severity: 'ok',
      message: '.agents/skills/ current (Cursor / Codex CLI / OpenCode / Gemini CLI)',
    });
  }

  const bridgeExists = existsSync(join(projectDir, '.claude', 'hooks', 'svs-bridge.mjs'));
  if (!bridgeExists) {
    checks.push({
      id: 'targets.hooks',
      category: 'Targets',
      severity: 'warn',
      message: '.claude/hooks/svs-bridge.mjs missing (cross-model hooks inactive)',
      fix: 'Run `npx start-vibing-stacks migrate --apply`.',
    });
  } else if (
    hooks.kimiMissing ||
    hooks.grokMissing ||
    hooks.codexMissing ||
    hooks.cursorMissing ||
    hooks.outdated
  ) {
    const missingList = [
      hooks.kimiMissing && 'kimi',
      hooks.grokMissing && 'grok',
      hooks.codexMissing && 'codex',
      hooks.cursorMissing && 'cursor',
      hooks.outdated && 'outdated',
    ].filter(Boolean);
    checks.push({
      id: 'targets.hooks',
      category: 'Targets',
      severity: 'warn',
      message: `Cross-CLI hooks pending (${missingList.join(', ')})`,
      fix: 'Run `npx start-vibing-stacks migrate --apply`.',
    });
  } else {
    checks.push({
      id: 'targets.hooks',
      category: 'Targets',
      severity: 'ok',
      message: 'Cross-CLI hooks current (Claude, Kimi, Grok, Codex CLI, Cursor)',
    });
  }

  if (mcpNeed.missing || mcpNeed.outdated) {
    checks.push({
      id: 'targets.mcp-sync',
      category: 'Targets',
      severity: 'warn',
      message: mcpNeed.missing
        ? 'MCP side-cars missing for configured Claude MCP servers'
        : `MCP side-cars outdated (${mcpNeed.installedVersion ?? '?'})`,
      fix: 'Run `npx start-vibing-stacks migrate --apply`.',
    });
  }

  return checks;
}

function hasBadCursorInterpolation(str: string): boolean {
  if (/\$CLAUDE_PROJECT_DIR\b|\$\{CLAUDE_PROJECT_DIR\}|\$HOME\b|\$\{HOME\}/.test(str)) {
    return true;
  }
  const re = /\$\{([^}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(str)) !== null) {
    const expr = m[1] || '';
    if (expr.startsWith('env:') || CURSOR_BUILTIN_VARS.has(expr)) continue;
    return true;
  }
  return false;
}

function checkMcpConfigs(projectDir: string): DoctorCheck[] {
  const checks: DoctorCheck[] = [];

  // 1. Validate `.cursor/mcp.json` against Cursor's strict schema
  const cursorMcp = join(projectDir, '.cursor', 'mcp.json');
  if (existsSync(cursorMcp)) {
    try {
      const parsed = JSON.parse(readFileSync(cursorMcp, 'utf8')) as {
        mcpServers?: Record<string, Record<string, unknown>>;
      };
      if (!parsed?.mcpServers || typeof parsed.mcpServers !== 'object') {
        checks.push({
          id: 'mcp.cursor',
          category: 'MCP',
          severity: 'fail',
          message: '.cursor/mcp.json missing top-level "mcpServers" object',
          fix: 'Run `npx start-vibing-stacks migrate --target cursor --apply`.',
        });
      } else {
        const errors: string[] = [];
        const warns: string[] = [];
        for (const [name, cfg] of Object.entries(parsed.mcpServers)) {
          if (!cfg || typeof cfg !== 'object') {
            errors.push(`${name}: invalid server object`);
            continue;
          }
          const hasCmd = typeof cfg.command === 'string' && cfg.command.trim().length > 0;
          const hasUrl = typeof cfg.url === 'string' && cfg.url.trim().length > 0;
          if (hasCmd && hasUrl) {
            errors.push(`${name}: cannot combine "command" and "url"`);
          } else if (!hasCmd && !hasUrl) {
            errors.push(`${name}: must specify either "command" (stdio) or "url" (remote)`);
          }
          if (hasUrl && 'type' in cfg) {
            errors.push(`${name}: remote Cursor MCP entry must NOT include "type": ${JSON.stringify(cfg.type)}`);
          }
          if (hasUrl && 'envFile' in cfg) {
            warns.push(`${name}: envFile is stdio-only in Cursor`);
          }
          if (hasCmd) {
            const cmd = String(cfg.command);
            const args = Array.isArray(cfg.args) ? cfg.args.map(String) : [];
            if ((cmd === 'npx' || cmd.endsWith('/npx')) && !args.some((a) => a === '-y' || a === '--yes')) {
              warns.push(`${name}: npx without -y may hang Cursor stdio startup`);
            }
            if (isMysqlMissingEnv(name, cfg)) {
              warns.push(`${name}: MYSQL_HOST/USER/DATABASE empty (will fail in Cursor)`);
            }
            if (hasBadCursorInterpolation(cmd) || args.some(hasBadCursorInterpolation)) {
              warns.push(`${name}: uses Claude-style \${VAR}/$CLAUDE_PROJECT_DIR instead of Cursor \${env:VAR}/\${workspaceFolder}`);
            }
          }
          if (cfg.env && typeof cfg.env === 'object' && !Array.isArray(cfg.env)) {
            for (const [ek, ev] of Object.entries(cfg.env as Record<string, unknown>)) {
              if (typeof ev !== 'string') {
                errors.push(`${name}.env.${ek}: must be string in Cursor`);
              } else if (hasBadCursorInterpolation(ev)) {
                warns.push(`${name}.env.${ek}: uses non-Cursor interpolation "${ev}"`);
              }
            }
          }
          if (cfg.headers && typeof cfg.headers === 'object' && !Array.isArray(cfg.headers)) {
            for (const [hk, hv] of Object.entries(cfg.headers as Record<string, unknown>)) {
              if (typeof hv === 'string' && hasBadCursorInterpolation(hv)) {
                warns.push(`${name}.headers.${hk}: uses non-Cursor interpolation`);
              }
            }
          }
        }

        if (errors.length > 0) {
          checks.push({
            id: 'mcp.cursor',
            category: 'MCP',
            severity: 'fail',
            message: `.cursor/mcp.json schema error(s): ${errors.slice(0, 3).join('; ')}`,
            fix: 'Run `npx start-vibing-stacks migrate --target cursor --apply` to normalize .cursor/mcp.json.',
          });
        } else if (warns.length > 0) {
          checks.push({
            id: 'mcp.cursor',
            category: 'MCP',
            severity: 'warn',
            message: `.cursor/mcp.json warning(s): ${warns.slice(0, 3).join('; ')}`,
            fix: 'Run `npx start-vibing-stacks migrate --target cursor --apply` to normalize .cursor/mcp.json.',
          });
        } else {
          checks.push({
            id: 'mcp.cursor',
            category: 'MCP',
            severity: 'ok',
            message: `.cursor/mcp.json valid (${Object.keys(parsed.mcpServers).length} server(s))`,
          });
        }
      }
    } catch {
      checks.push({
        id: 'mcp.cursor',
        category: 'MCP',
        severity: 'fail',
        message: '.cursor/mcp.json is invalid JSON',
        fix: 'Fix syntax or re-run `npx start-vibing-stacks migrate --target cursor --apply`.',
      });
    }
  }

  // 2. Validate `.kimi-code/mcp.json`
  const kimiMcp = join(projectDir, '.kimi-code', 'mcp.json');
  if (existsSync(kimiMcp)) {
    try {
      const parsed = JSON.parse(readFileSync(kimiMcp, 'utf8')) as {
        mcpServers?: Record<string, Record<string, unknown>>;
      };
      const servers = parsed?.mcpServers && typeof parsed.mcpServers === 'object' ? parsed.mcpServers : {};
      const count = Object.keys(servers).length;
      const warns: string[] = [];
      for (const [name, cfg] of Object.entries(servers)) {
        if (!cfg || typeof cfg !== 'object') continue;
        if (isMysqlMcp(name, cfg)) {
          warns.push(`${name}: @benborla29/mcp-server-mysql exits unexpectedly in Kimi when DB is unreachable on boot`);
        } else if (typeof cfg.command === 'string') {
          const cmd = cfg.command;
          const args = Array.isArray(cfg.args) ? cfg.args.map(String) : [];
          if ((cmd === 'npx' || cmd.endsWith('/npx')) && !args.some((a) => a === '-y' || a === '--yes')) {
            warns.push(`${name}: npx without -y may hang Kimi stdio startup`);
          }
        }
      }
      if (warns.length > 0) {
        checks.push({
          id: 'mcp.kimi',
          category: 'MCP',
          severity: 'warn',
          message: `.kimi-code/mcp.json warning(s): ${warns.slice(0, 3).join('; ')}`,
          fix: 'Run `npx start-vibing-stacks migrate --target kimi --apply` to clean .kimi-code/mcp.json.',
        });
      } else {
        checks.push({
          id: 'mcp.kimi',
          category: 'MCP',
          severity: 'ok',
          message: `.kimi-code/mcp.json valid (${count} server(s))`,
        });
      }
    } catch {
      checks.push({
        id: 'mcp.kimi',
        category: 'MCP',
        severity: 'fail',
        message: '.kimi-code/mcp.json is invalid JSON',
        fix: 'Run `npx start-vibing-stacks migrate --target kimi --apply`.',
      });
    }
  }

  // 3. Validate `.codex/config.toml` & `.grok/config.toml`
  for (const [id, rel] of [
    ['mcp.codex', '.codex/config.toml'],
    ['mcp.grok', '.grok/config.toml'],
  ] as const) {
    const full = join(projectDir, rel);
    if (!existsSync(full)) continue;
    const raw = readFileSync(full, 'utf8');
    const serverHeaders = raw.match(/^\[mcp_servers\.[^\]]+\]/gm)?.length ?? 0;
    checks.push({
      id,
      category: 'MCP',
      severity: 'ok',
      message: `${rel} present (${serverHeaders} MCP server block(s))`,
    });
  }

  return checks;
}

function checkMultiInstanceBus(projectDir: string): DoctorCheck[] {
  const checks: DoctorCheck[] = [];
  const stateDir = join(projectDir, '.claude', 'state');
  if (!existsSync(stateDir)) {
    return checks;
  }
  let corruptSessions = 0;
  const sessDir = join(stateDir, 'sessions');
  if (existsSync(sessDir)) {
    try {
      for (const f of readdirSync(sessDir)) {
        if (!f.endsWith('.json')) continue;
        try {
          JSON.parse(readFileSync(join(sessDir, f), 'utf8'));
        } catch {
          corruptSessions++;
        }
      }
    } catch {}
  }

  let badHandoffs = 0;
  const handoffPath = join(stateDir, 'handoffs.jsonl');
  if (existsSync(handoffPath)) {
    try {
      for (const line of readFileSync(handoffPath, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          const row = JSON.parse(line) as { ts?: string; sessionId?: string };
          if (!row.ts || !row.sessionId) badHandoffs++;
        } catch {
          badHandoffs++;
        }
      }
    } catch {}
  }

  let badThreads = 0;
  const threadsPath = join(stateDir, 'threads.jsonl');
  if (existsSync(threadsPath)) {
    try {
      for (const line of readFileSync(threadsPath, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          const row = JSON.parse(line) as { threadId?: string; ts?: string };
          if (!row.threadId || !row.ts) badThreads++;
        } catch {
          badThreads++;
        }
      }
    } catch {}
  }

  if (corruptSessions > 0 || badHandoffs > 0 || badThreads > 0) {
    checks.push({
      id: 'bus.integrity',
      category: 'Multi-Instance',
      severity: 'warn',
      message: `.claude/state/ has ${corruptSessions} corrupt session(s), ${badHandoffs} malformed handoff(s), and ${badThreads} malformed thread line(s)`,
      fix: 'Run `npx tsx .claude/hooks/peers.ts cleanup`.',
    });
  } else {
    checks.push({
      id: 'bus.integrity',
      category: 'Multi-Instance',
      severity: 'ok',
      message: 'Multi-instance bus (.claude/state/) healthy',
    });
  }

  // Verify local zero-dep svs-peers MCP server script if hooks exist
  const hooksDir = join(projectDir, '.claude', 'hooks');
  if (existsSync(hooksDir)) {
    const mcpScript = join(hooksDir, 'svs-mcp.mjs');
    if (!existsSync(mcpScript)) {
      checks.push({
        id: 'bus.mcp-server',
        category: 'Multi-Instance',
        severity: 'warn',
        message: 'Local SVS peer MCP server (.claude/hooks/svs-mcp.mjs) missing',
        fix: 'Run `npx --yes start-vibing-stacks@latest migrate --apply` to install svs-mcp.mjs and wire `svs-peers` across all 5 targets.',
      });
    } else {
      checks.push({
        id: 'bus.mcp-server',
        category: 'Multi-Instance',
        severity: 'ok',
        message: 'Local SVS peer MCP server (.claude/hooks/svs-mcp.mjs) installed',
      });
    }
  }
  return checks;
}

function isLiveSocketOrPipe(p: string): boolean {
  if (!p) return false;
  if (/^\\\\\.\\pipe\\/i.test(p)) return true;
  try {
    const st = lstatSync(p);
    if (st.isSymbolicLink()) return false;
    return st.isSocket();
  } catch {
    return false;
  }
}

function defaultRunCmd(bin: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  try {
    const r = spawnSync(bin, args, {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    });
    return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
  } catch (err) {
    return { status: 1, stdout: '', stderr: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Passive active-peer wake-up diagnostics (`svs doctor --wake`).
 * Never sends messages or wakes any live agent — only inspects local config, sockets,
 * CLI capabilities, and MCP wiring so setup gaps are obvious in <200ms.
 */
export function checkWakeChannels(
  projectDir: string,
  overrides: WakeCheckOverrides = {}
): DoctorCheck[] {
  const checks: DoctorCheck[] = [];
  const env = overrides.env ?? process.env;
  const home = overrides.homeDir || env['HOME'] || env['USERPROFILE'] || homedir();
  const hasBin = overrides.probeBinary ?? isBinaryOnPath;
  const runCmd = overrides.runCommand ?? defaultRunCmd;
  const sourceRepo = isSvsSourceRepository(projectDir);

  // 0. SVS bus + MCP server wiring
  const mcpPath = sourceRepo
    ? join(projectDir, 'stacks', '_shared', 'hooks', 'svs-mcp.mjs')
    : join(projectDir, '.claude', 'hooks', 'svs-mcp.mjs');
  const wakePath = sourceRepo
    ? join(projectDir, 'stacks', '_shared', 'hooks', '_wake.ts')
    : join(projectDir, '.claude', 'hooks', '_wake.ts');

  if (!existsSync(mcpPath) || !existsSync(wakePath)) {
    checks.push({
      id: 'wake.bus-mcp',
      category: 'Wake',
      severity: 'warn',
      message: 'SVS wake/MCP bus files missing in this project (.claude/hooks/_wake.ts or svs-mcp.mjs)',
      fix: 'Run `npx --yes start-vibing-stacks@latest migrate --apply` to install _wake.ts, peers.ts v2.1+, and svs-mcp.mjs.',
    });
  } else if (sourceRepo) {
    checks.push({
      id: 'wake.bus-mcp',
      category: 'Wake',
      severity: 'ok',
      message: 'SVS wake engine (_wake.ts) & zero-dep MCP server (svs-mcp.mjs) present in source repository',
    });
  } else {
    const wiredTargets: string[] = [];
    const missingTargets: string[] = [];
    const jsonChecks: Array<[string, string]> = [
      ['claude', join(projectDir, '.mcp.json')],
      ['cursor', join(projectDir, '.cursor', 'mcp.json')],
      ['kimi', join(projectDir, '.kimi-code', 'mcp.json')],
    ];
    for (const [label, file] of jsonChecks) {
      if (existsSync(file) && readFileSync(file, 'utf8').includes(`"${SVS_PEERS_MCP_ID}"`)) {
        wiredTargets.push(label);
      } else {
        missingTargets.push(label);
      }
    }
    const claudeMcpPath = join(projectDir, '.mcp.json');
    if (
      existsSync(claudeMcpPath) &&
      /\$\{?CLAUDE_PROJECT_DIR\}?\/\.claude\/hooks\/svs-mcp\.mjs/.test(readFileSync(claudeMcpPath, 'utf8'))
    ) {
      checks.push({
        id: 'wake.claude-mcp-path',
        category: 'Wake',
        severity: 'warn',
        message: '.mcp.json uses unexpanded ${CLAUDE_PROJECT_DIR} for svs-peers (Claude Code only expands it in hooks, causing CONNECTION_CLOSED)',
        fix: 'Run `npx --yes start-vibing-stacks@latest migrate --apply` to switch `.mcp.json` to `.claude/hooks/svs-mcp.mjs`.',
      });
    }
    const tomlChecks: Array<[string, string]> = [
      ['codex', join(projectDir, '.codex', 'config.toml')],
      ['grok', join(projectDir, '.grok', 'config.toml')],
    ];
    for (const [label, file] of tomlChecks) {
      if (existsSync(file) && /\[mcp_servers\.["']?svs-peers["']?\]|svs-mcp\.mjs/.test(readFileSync(file, 'utf8'))) {
        wiredTargets.push(label);
      } else {
        missingTargets.push(label);
      }
    }

    checks.push({
      id: 'wake.bus-mcp',
      category: 'Wake',
      severity: missingTargets.length === 0 ? 'ok' : 'warn',
      message:
        missingTargets.length === 0
          ? `svs-peers local MCP wired across all 5 targets (${wiredTargets.join(', ')})`
          : `svs-peers local MCP wired in [${wiredTargets.join(', ') || 'none'}]; missing in [${missingTargets.join(', ')}]`,
      ...(missingTargets.length > 0
        ? { fix: 'Run `npx --yes start-vibing-stacks@latest migrate --apply` to register svs-peers MCP in all 5 targets.' }
        : {}),
    });
  }

  // 1. Claude Code (CLAUDE_CODE_MESSAGING_SOCKET + CLI version >= 2.1.224)
  const envClaudeSock = (env['CLAUDE_CODE_MESSAGING_SOCKET'] || '').trim();
  let liveClaudeSessionSockets = 0;
  const sessDir = join(projectDir, '.claude', 'state', 'sessions');
  if (existsSync(sessDir)) {
    try {
      for (const f of readdirSync(sessDir)) {
        if (!f.endsWith('.json')) continue;
        try {
          const rec = JSON.parse(readFileSync(join(sessDir, f), 'utf8')) as {
            target?: string;
            messagingSocket?: string;
          };
          if ((rec.target || 'claude') === 'claude' && rec.messagingSocket && isLiveSocketOrPipe(rec.messagingSocket)) {
            liveClaudeSessionSockets++;
          }
        } catch {}
      }
    } catch {}
  }

  if (envClaudeSock && isLiveSocketOrPipe(envClaudeSock)) {
    checks.push({
      id: 'wake.claude',
      category: 'Wake',
      severity: 'ok',
      message: `Claude Code: READY (wake:socket active via CLAUDE_CODE_MESSAGING_SOCKET)`,
    });
  } else if (liveClaudeSessionSockets > 0) {
    checks.push({
      id: 'wake.claude',
      category: 'Wake',
      severity: 'ok',
      message: `Claude Code: READY (${liveClaudeSessionSockets} live session socket(s) registered in .claude/state/sessions/)`,
    });
  } else if (hasBin('claude')) {
    const v = runCmd('claude', ['--version']);
    const verMatch = /(\d+\.\d+\.\d+)/.exec(`${v.stdout} ${v.stderr}`);
    const parsed = verMatch?.[1] ? semver.valid(verMatch[1]) : null;
    if (parsed && semver.lt(parsed, '2.1.224')) {
      checks.push({
        id: 'wake.claude',
        category: 'Wake',
        severity: 'warn',
        message: `Claude Code ${parsed}: below v2.1.224 inbox-socket floor (will fall back to SVS inbox)`,
        fix: 'Upgrade Claude Code to >= 2.1.224 (`claude update` or `npm i -g @anthropic-ai/claude-code@latest`).',
      });
    } else {
      checks.push({
        id: 'wake.claude',
        category: 'Wake',
        severity: 'ok',
        message: `Claude Code${parsed ? ` ${parsed}` : ''}: installed (socket auto-captured on SessionStart unless --bare)`,
      });
    }
  } else {
    checks.push({
      id: 'wake.claude',
      category: 'Wake',
      severity: 'ok',
      message: 'Claude Code: not installed on PATH (skipped)',
    });
  }

  // 1b. Claude Code inbound delivery policy (`crossSessionInbound` in ~/.claude/settings.json)
  // Repo settings can only tighten (`hold`/`refuse`), never relax to `accept`.
  const claudeActiveOrInstalled =
    Boolean(envClaudeSock && isLiveSocketOrPipe(envClaudeSock)) ||
    liveClaudeSessionSockets > 0 ||
    hasBin('claude');
  if (claudeActiveOrInstalled) {
    const repoSettingsFiles = [
      join(projectDir, '.claude', 'settings.json'),
      join(projectDir, '.claude', 'settings.local.json'),
    ];
    let repoTightening: { file: string; value: string } | null = null;
    for (const sf of repoSettingsFiles) {
      const st = readClaudeCrossSessionInbound(sf);
      if (st.value === 'hold' || st.value === 'refuse' || st.value === 'invalid') {
        repoTightening = { file: relative(projectDir, sf), value: st.value };
        break;
      }
    }
    const userClaudeInbound = readClaudeCrossSessionInbound(join(home, '.claude', 'settings.json'));
    if (repoTightening) {
      checks.push({
        id: 'wake.claude-inbound',
        category: 'Wake',
        severity: 'warn',
        message: `Claude Code inbound policy: ${repoTightening.file} sets crossSessionInbound="${repoTightening.value}" (repo settings override user "accept" and hold/refuse wakes)`,
        fix: `Remove "crossSessionInbound" from ${repoTightening.file} and set "crossSessionInbound": "accept" in ~/.claude/settings.json.`,
      });
    } else if (userClaudeInbound.value === 'accept') {
      checks.push({
        id: 'wake.claude-inbound',
        category: 'Wake',
        severity: 'ok',
        message: 'Claude Code inbound policy: READY (~/.claude/settings.json crossSessionInbound="accept")',
      });
    } else if (userClaudeInbound.value === 'hold' || userClaudeInbound.value === 'refuse') {
      checks.push({
        id: 'wake.claude-inbound',
        category: 'Wake',
        severity: 'warn',
        message: `Claude Code inbound policy: ~/.claude/settings.json sets crossSessionInbound="${userClaudeInbound.value}" (cross-CLI wakes from Grok/Codex/Kimi will be held or refused)`,
        fix: 'Set "crossSessionInbound": "accept" in ~/.claude/settings.json (or `/config → Messaging → Messages from your other sessions → Always deliver`).',
      });
    } else if (userClaudeInbound.value === 'invalid') {
      checks.push({
        id: 'wake.claude-inbound',
        category: 'Wake',
        severity: 'warn',
        message: 'Claude Code inbound policy: ~/.claude/settings.json has an unrecognized or malformed crossSessionInbound value (Claude fails closed to hold)',
        fix: 'Set "crossSessionInbound": "accept" (valid values: "accept", "hold", "refuse") in ~/.claude/settings.json.',
      });
    } else {
      checks.push({
        id: 'wake.claude-inbound',
        category: 'Wake',
        severity: 'warn',
        message: 'Claude Code inbound policy: ~/.claude/settings.json lacks "crossSessionInbound": "accept" — BypassMode sessions hold wakes from Grok/Codex/Kimi behind a confirmation prompt',
        fix: 'Run `npx --yes start-vibing-stacks@latest migrate --apply` or set "crossSessionInbound": "accept" in ~/.claude/settings.json (`/config → Messaging → Messages from your other sessions`).',
      });
    }
  }

  // 2. OpenAI Codex CLI (`codex queue --thread` >= 0.149.0)
  if (hasBin('codex')) {
    const q = runCmd('codex', ['queue', '--help']);
    if (q.status === 0) {
      const v = runCmd('codex', ['--version']);
      const ver = /(\d+\.\d+\.\d+)/.exec(`${v.stdout} ${v.stderr}`)?.[1];
      checks.push({
        id: 'wake.codex',
        category: 'Wake',
        severity: 'ok',
        message: `Codex CLI${ver ? ` ${ver}` : ''}: READY (wake:cli — \`codex queue --thread\` supported)`,
      });
    } else {
      checks.push({
        id: 'wake.codex',
        category: 'Wake',
        severity: 'warn',
        message: 'Codex CLI: installed, but `codex queue` subcommand is unavailable (will fall back to SVS inbox)',
        fix: 'Upgrade OpenAI Codex CLI to >= 0.149.0 (`npm i -g @openai/codex@latest` or `brew upgrade codex`).',
      });
    }
  } else {
    checks.push({
      id: 'wake.codex',
      category: 'Wake',
      severity: 'ok',
      message: 'Codex CLI: not installed on PATH (skipped)',
    });
  }

  // 3. Grok Build (`[cli] use_leader = true` + `~/.grok/leader.sock`)
  const grokSocket = (env['GROK_LEADER_SOCKET'] || '').trim() || join(home, '.grok', 'leader.sock');
  const grokSocketLive = isLiveSocketOrPipe(grokSocket);
  const grokCfgPath = join(home, '.grok', 'config.toml');
  const grokCfg = existsSync(grokCfgPath) ? readFileSync(grokCfgPath, 'utf8') : '';
  const grokUseLeader = /^\s*use_leader\s*=\s*true\b/m.test(grokCfg);

  if (grokSocketLive) {
    checks.push({
      id: 'wake.grok',
      category: 'Wake',
      severity: 'ok',
      message: `Grok Build: READY (wake:leader live at ${grokSocket})`,
    });
  } else if (hasBin('grok') || existsSync(grokCfgPath)) {
    checks.push({
      id: 'wake.grok',
      category: 'Wake',
      severity: 'warn',
      message: grokUseLeader
        ? `Grok Build: use_leader = true configured, but leader socket not active (${grokSocket})`
        : 'Grok Build: leader mode disabled — idle peers will fall back to SVS inbox',
      fix: grokUseLeader
        ? 'Start a Grok session (`grok` or `grok --leader`, without `--sandbox`) to bring up ~/.grok/leader.sock.'
        : 'Add `[cli]` with `use_leader = true` to ~/.grok/config.toml (or launch with `grok --leader`).',
    });
  } else {
    checks.push({
      id: 'wake.grok',
      category: 'Wake',
      severity: 'ok',
      message: 'Grok Build: not installed on PATH (skipped)',
    });
  }

  // 4. Kimi Code (local KAP HTTP REST server in ~/.kimi-code/server/instances/*.json + server.token)
  const kimiHome = join(home, '.kimi-code');
  const kimiInstDir = join(kimiHome, 'server', 'instances');
  const kimiTokenPath = join(kimiHome, 'server.token');
  let kimiLiveCount = 0;
  if (existsSync(kimiInstDir)) {
    try {
      for (const f of readdirSync(kimiInstDir)) {
        if (!f.endsWith('.json')) continue;
        try {
          const j = JSON.parse(readFileSync(join(kimiInstDir, f), 'utf8')) as {
            url?: string;
            host?: string;
            port?: number;
          };
          if (j.url || (j.host && j.port)) kimiLiveCount++;
        } catch {}
      }
    } catch {}
  }
  const hasKimiToken = existsSync(kimiTokenPath) && readFileSync(kimiTokenPath, 'utf8').trim().length > 0;

  if (kimiLiveCount > 0 && hasKimiToken) {
    checks.push({
      id: 'wake.kimi',
      category: 'Wake',
      severity: 'ok',
      message: `Kimi Code: READY (wake:kap — ${kimiLiveCount} local KAP server instance(s) + server.token)`,
    });
  } else if (hasBin('kimi') || existsSync(kimiHome)) {
    checks.push({
      id: 'wake.kimi',
      category: 'Wake',
      severity: 'warn',
      message:
        kimiLiveCount > 0 && !hasKimiToken
          ? 'Kimi Code: KAP instance found, but ~/.kimi-code/server.token is missing'
          : 'Kimi Code: no live KAP server instance (~/.kimi-code/server/instances/) — plain CLI falls back to SVS inbox',
      fix: 'Open Kimi Desktop or run `kimi web` to expose the local loopback KAP REST server.',
    });
  } else {
    checks.push({
      id: 'wake.kimi',
      category: 'Wake',
      severity: 'ok',
      message: 'Kimi Code: not installed on PATH (skipped)',
    });
  }

  // 5. Cursor (Cloud Agents API via CURSOR_API_KEY; local IDE is inbox-only by platform design)
  const hasCursorKey = Boolean((env['CURSOR_API_KEY'] || '').trim());
  checks.push({
    id: 'wake.cursor',
    category: 'Wake',
    severity: 'ok',
    message: hasCursorKey
      ? 'Cursor: Cloud Agents (bc-*) READY via CURSOR_API_KEY; local IDE uses lossless SVS inbox (postToolUse/sessionStart)'
      : 'Cursor: local IDE uses lossless SVS inbox (no external wake IPC); set CURSOR_API_KEY to enable Cloud Agents (bc-*) wake/steer',
  });

  // 6. External Webhook Peers (`@grokbot` / `SVS_WEBHOOK_<NAME>_*` / `0o600 ~/.svs/webhooks.json`)
  const webhookFilePath = join(home, '.svs', 'webhooks.json');
  const webhookMap = new Map<string, { hasEndpoint: boolean; hasSecret: boolean; allowUnauth: boolean; secretEnv: string }>();
  if (existsSync(webhookFilePath)) {
    try {
      const parsed = JSON.parse(readFileSync(webhookFilePath, 'utf8')) as Record<string, unknown>;
      const rawMap =
        parsed && typeof parsed === 'object' && parsed['webhooks'] && typeof parsed['webhooks'] === 'object'
          ? (parsed['webhooks'] as Record<string, unknown>)
          : parsed;
      if (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)) {
        for (const [k, v] of Object.entries(rawMap)) {
          const slug = k.trim().replace(/^@+/, '').toLowerCase();
          if (!slug || !v || typeof v !== 'object' || Array.isArray(v)) continue;
          const rec = v as { id?: string; url?: string; secret?: string; secretEnv?: string; allowUnauthenticated?: boolean };
          const sEnv = rec.secretEnv || (slug === 'grokbot' ? 'GROKBOT_WEBHOOK_SECRET' : `SVS_WEBHOOK_${slug.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_SECRET`);
          webhookMap.set(slug, {
            hasEndpoint: Boolean((rec.id && rec.id.trim()) || (rec.url && rec.url.trim())),
            hasSecret: Boolean((rec.secret && rec.secret.trim()) || (env[sEnv] && env[sEnv]!.trim())),
            allowUnauth: Boolean(rec.allowUnauthenticated),
            secretEnv: sEnv,
          });
        }
      }
    } catch {
      /* ignore malformed webhooks.json */
    }
  }
  const envGbEndpoint = Boolean((env['GROKBOT_WEBHOOK_ID'] || '').trim() || (env['GROKBOT_WEBHOOK_URL'] || '').trim());
  const envGbSecret = Boolean((env['GROKBOT_WEBHOOK_SECRET'] || '').trim());
  if (envGbEndpoint || envGbSecret) {
    const prev = webhookMap.get('grokbot');
    webhookMap.set('grokbot', {
      hasEndpoint: envGbEndpoint || Boolean(prev?.hasEndpoint),
      hasSecret: envGbSecret || Boolean(prev?.hasSecret),
      allowUnauth: Boolean(prev?.allowUnauth),
      secretEnv: prev?.secretEnv || 'GROKBOT_WEBHOOK_SECRET',
    });
  }
  for (const key of Object.keys(env)) {
    const m = /^SVS_WEBHOOK_([A-Z0-9_]+)_(ID|URL|SECRET)$/.exec(key);
    if (!m?.[1]) continue;
    const rawUpper = m[1];
    const slug = rawUpper.toLowerCase().replace(/_/g, '-');
    const prev = webhookMap.get(slug);
    const sEnv = `SVS_WEBHOOK_${rawUpper}_SECRET`;
    webhookMap.set(slug, {
      hasEndpoint:
        Boolean((env[`SVS_WEBHOOK_${rawUpper}_ID`] || '').trim() || (env[`SVS_WEBHOOK_${rawUpper}_URL`] || '').trim()) ||
        Boolean(prev?.hasEndpoint),
      hasSecret: Boolean((env[sEnv] || '').trim()) || Boolean(prev?.hasSecret),
      allowUnauth: Boolean(prev?.allowUnauth),
      secretEnv: prev?.secretEnv || sEnv,
    });
  }

  const configuredWebhooks = [...webhookMap.entries()].filter(([, w]) => w.hasEndpoint);
  const missingSecretWebhooks = configuredWebhooks.filter(([, w]) => !w.hasSecret && !w.allowUnauth);
  if (configuredWebhooks.length === 0) {
    checks.push({
      id: 'wake.webhooks',
      category: 'Wake',
      severity: 'ok',
      message: 'External webhooks: none configured (optional — set GROKBOT_WEBHOOK_ID + GROKBOT_WEBHOOK_SECRET or ~/.svs/webhooks.json for @grokbot)',
    });
  } else if (missingSecretWebhooks.length > 0) {
    const names = missingSecretWebhooks.map(([n, w]) => `@${n} (missing ${w.secretEnv})`).join(', ');
    checks.push({
      id: 'wake.webhooks',
      category: 'Wake',
      severity: 'warn',
      message: `External webhooks: endpoint configured, but Bearer secret missing for ${names}`,
      fix: 'Export the secret env var (e.g. GROKBOT_WEBHOOK_SECRET in ~/.zshrc) or store it in 0o600 ~/.svs/webhooks.json.',
    });
  } else {
    const handles = configuredWebhooks.map(([n]) => `@${n}`).join(', ');
    checks.push({
      id: 'wake.webhooks',
      category: 'Wake',
      severity: 'ok',
      message: `External webhooks: READY (${handles} configured with Bearer auth)`,
    });
  }

  return checks;
}

interface PackageLockDependency {
  version?: string;
  dependencies?: Record<string, PackageLockDependency>;
}

function checkLockfileCves(projectDir: string): DoctorCheck[] {
  const hits: string[] = [];

  // Node.js (package-lock.json preferred, fallback package.json)
  const pkgLock = join(projectDir, 'package-lock.json');
  const pkgJson = join(projectDir, 'package.json');
  const jsVersions = new Map<string, Set<string>>();
  const addJsVersion = (name: string, version: string): void => {
    const versions = jsVersions.get(name) ?? new Set<string>();
    versions.add(version);
    jsVersions.set(name, versions);
  };

  if (existsSync(pkgLock)) {
    try {
      const lock = JSON.parse(readFileSync(pkgLock, 'utf8')) as {
        packages?: Record<string, { version?: string }>;
        dependencies?: Record<string, PackageLockDependency>;
      };
      if (lock.packages) {
        for (const [k, v] of Object.entries(lock.packages)) {
          if (!v?.version || !k.includes('node_modules/')) continue;
          const pkgName = k.slice(k.lastIndexOf('node_modules/') + 'node_modules/'.length);
          addJsVersion(pkgName, v.version);
        }
      } else if (lock.dependencies) {
        const visitDependencies = (
          dependencies: Record<string, PackageLockDependency>,
        ): void => {
          for (const [name, dependency] of Object.entries(dependencies)) {
            if (dependency?.version) addJsVersion(name, dependency.version);
            if (dependency?.dependencies) visitDependencies(dependency.dependencies);
          }
        };
        visitDependencies(lock.dependencies);
      }
    } catch {}
  }
  const hasJsLock = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock'].some(
    (name) => existsSync(join(projectDir, name)),
  );
  if (!hasJsLock && existsSync(pkgJson)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgJson, 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      for (const [k, v] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
        addJsVersion(k, v);
      }
    } catch {}
  }

  for (const lockName of ['pnpm-lock.yaml', 'bun.lock']) {
    const lockPath = join(projectDir, lockName);
    if (!existsSync(lockPath)) continue;
    try {
      const raw = readFileSync(lockPath, 'utf8');
      const packageVersion =
        /(?:^|[\s"'[/])(@[^@\s"'\]]+\/[^@\s"'\]]+|[A-Za-z0-9_.-]+)@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/gm;
      let match: RegExpExecArray | null;
      while ((match = packageVersion.exec(raw)) !== null) {
        if (match[1] && match[2]) addJsVersion(match[1], match[2]);
      }
    } catch {}
  }

  const yarnLock = join(projectDir, 'yarn.lock');
  if (existsSync(yarnLock)) {
    try {
      const lines = readFileSync(yarnLock, 'utf8').split(/\r?\n/);
      let pending: string[] = [];
      for (const line of lines) {
        if (line && !/^\s/.test(line) && line.endsWith(':')) {
          pending = Array.from(
            line.matchAll(/(?:^|,\s*|")(@[^@\s"]+\/[^@\s"]+|[A-Za-z0-9_.-]+)@/g),
            (match) => match[1] as string,
          );
          continue;
        }
        const version =
          /^\s+version\s+"([^"]+)"/.exec(line)?.[1] ??
          /^\s+version:\s*"?([^"\s]+)"?/.exec(line)?.[1];
        if (version) {
          for (const name of pending) addJsVersion(name, version);
          pending = [];
        }
      }
    } catch {}
  }

  for (const rule of JS_SECURITY_FLOORS) {
    for (const version of jsVersions.get(rule.pkg) ?? []) {
      const hit = evaluateVersionAgainstRule(version, rule);
      if (hit) hits.push(hit);
    }
  }

  // PHP (composer.lock)
  const composerLock = join(projectDir, 'composer.lock');
  if (existsSync(composerLock)) {
    try {
      const lock = JSON.parse(readFileSync(composerLock, 'utf8')) as {
        packages?: Array<{ name?: string; version?: string }>;
        'packages-dev'?: Array<{ name?: string; version?: string }>;
      };
      const phpMap = new Map<string, string>();
      for (const p of [...(lock.packages || []), ...(lock['packages-dev'] || [])]) {
        if (p.name && p.version) phpMap.set(p.name.toLowerCase(), p.version);
      }
      for (const rule of PHP_SECURITY_FLOORS) {
        const ver = phpMap.get(rule.pkg);
        if (!ver) continue;
        const hit = evaluateVersionAgainstRule(ver, rule);
        if (hit) hits.push(hit);
      }
    } catch {}
  }

  // Python (requirements.txt and pyproject.toml)
  const pyDeps: Array<{ name: string; ver: string }> = [];
  const requirementFiles = listRecursiveMatchingFiles(projectDir, (name, filePath) =>
    /^requirements.*\.txt$/i.test(name) ||
    (dirname(filePath).split(/[\\/]/).at(-1)?.toLowerCase() === 'requirements' &&
      /\.txt$/i.test(name)),
  );
  for (const reqTxt of requirementFiles) {
    try {
      const lines = readFileSync(reqTxt, 'utf8').split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.split('#')[0]?.trim() || '';
        if (!line) continue;
        const m = /^([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*(?:==|>=|~=)\s*([0-9][^\s,;]*)/.exec(line);
        if (m?.[1]) {
          pyDeps.push({ name: m[1].toLowerCase().replace(/_/g, '-'), ver: m[2] || '0.0.0' });
        } else {
          const bare = /^([A-Za-z0-9_.-]+)\s*$/.exec(line);
          if (bare?.[1]) pyDeps.push({ name: bare[1].toLowerCase().replace(/_/g, '-'), ver: '0.0.0' });
        }
      }
    } catch {}
  }
  const pyprojectToml = join(projectDir, 'pyproject.toml');
  if (existsSync(pyprojectToml)) {
    try {
      const raw = readFileSync(pyprojectToml, 'utf8');
      const depRe = /["']([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*(?:(==|>=|~=)\s*([0-9][^"',;\s]*))?["']/g;
      let m: RegExpExecArray | null;
      while ((m = depRe.exec(raw)) !== null) {
        if (!m[1]) continue;
        pyDeps.push({
          name: m[1].toLowerCase().replace(/_/g, '-'),
          ver: m[3] || '0.0.0',
        });
      }
      const poetryDepRe =
        /^\s*([A-Za-z0-9_.-]+)\s*=\s*["'](?:[~^]|>=|==)?\s*([0-9][^"',;\s]*)["']/gm;
      while ((m = poetryDepRe.exec(raw)) !== null) {
        if (!m[1] || !m[2]) continue;
        pyDeps.push({
          name: m[1].toLowerCase().replace(/_/g, '-'),
          ver: m[2],
        });
      }
      const poetryInlineRe =
        /^\s*([A-Za-z0-9_.-]+)\s*=\s*\{[^}\n]*version\s*=\s*["'](?:[~^]|>=|==)?\s*([0-9][^"',;\s}]*)["'][^}\n]*\}/gm;
      while ((m = poetryInlineRe.exec(raw)) !== null) {
        if (!m[1] || !m[2]) continue;
        pyDeps.push({
          name: m[1].toLowerCase().replace(/_/g, '-'),
          ver: m[2],
        });
      }
    } catch {}
  }
  for (const lockName of ['uv.lock', 'poetry.lock']) {
    const lockPath = join(projectDir, lockName);
    if (!existsSync(lockPath)) continue;
    try {
      const raw = readFileSync(lockPath, 'utf8');
      const packageBlock = /\[\[package\]\]([\s\S]*?)(?=\n\[\[package\]\]|\s*$)/g;
      let block: RegExpExecArray | null;
      while ((block = packageBlock.exec(raw)) !== null) {
        const name = /^\s*name\s*=\s*["']([^"']+)["']/m.exec(block[1] ?? '')?.[1];
        const version = /^\s*version\s*=\s*["']([^"']+)["']/m.exec(block[1] ?? '')?.[1];
        if (name && version) {
          pyDeps.push({ name: name.toLowerCase().replace(/_/g, '-'), ver: version });
        }
      }
    } catch {}
  }
  const seenPyHits = new Set<string>();
  for (const dep of pyDeps) {
    const rule = PY_SECURITY_FLOORS.find((r) => r.pkg === dep.name);
    if (!rule) continue;
    if (!rule.banned && dep.ver === '0.0.0') continue;
    const hit = evaluateVersionAgainstRule(dep.ver, rule);
    if (hit && !seenPyHits.has(hit)) {
      seenPyHits.add(hit);
      hits.push(hit);
    }
  }

  // Rust / Cargo (resolved Cargo.lock files authoritative across root + src-tauri; Cargo.toml fallback for unlocked crates)
  const cargoLockFiles = listRecursiveMatchingFiles(projectDir, (name, filePath) =>
    name === 'Cargo.lock' && !filePath.replaceAll('\\', '/').includes('/target/'),
  );
  const cargoLockDeps: Array<{ name: string; ver: string }> = [];
  const lockedCargoNames = new Set<string>();
  for (const cargoLock of cargoLockFiles) {
    try {
      const raw = readFileSync(cargoLock, 'utf8');
      const packageBlock = /\[\[package\]\]([\s\S]*?)(?=\n\[\[package\]\]|\s*$)/g;
      let block: RegExpExecArray | null;
      while ((block = packageBlock.exec(raw)) !== null) {
        const name = /^\s*name\s*=\s*["']([^"']+)["']/m.exec(block[1] ?? '')?.[1];
        const version = /^\s*version\s*=\s*["']([^"']+)["']/m.exec(block[1] ?? '')?.[1];
        if (name && version) {
          const norm = name.toLowerCase().replace(/_/g, '-');
          lockedCargoNames.add(norm);
          cargoLockDeps.push({ name: norm, ver: version });
        }
      }
    } catch {}
  }

  const cargoTomlFiles = listRecursiveMatchingFiles(projectDir, (name, filePath) =>
    name === 'Cargo.toml' && !filePath.replaceAll('\\', '/').includes('/target/'),
  );
  const cargoManifestDeps: Array<{ name: string; ver: string }> = [];
  for (const cargoToml of cargoTomlFiles) {
    try {
      const raw = readFileSync(cargoToml, 'utf8');
      const depRe = /^\s*([A-Za-z0-9_-]+)\s*=\s*(?:["'](?:[~^]|>=|==)?\s*([0-9][^"'\s]*)["']|\{[^}\n]*version\s*=\s*["'](?:[~^]|>=|==)?\s*([0-9][^"'\s}]*)["'])/gm;
      let m: RegExpExecArray | null;
      while ((m = depRe.exec(raw)) !== null) {
        const ver = m[2] || m[3];
        if (m[1] && ver) {
          const norm = m[1].toLowerCase().replace(/_/g, '-');
          if (!lockedCargoNames.has(norm)) {
            cargoManifestDeps.push({ name: norm, ver });
          }
        }
      }
    } catch {}
  }

  const seenCargoHits = new Set<string>();
  for (const dep of [...cargoLockDeps, ...cargoManifestDeps]) {
    const rule = CARGO_SECURITY_FLOORS.find((r) => r.pkg === dep.name);
    if (!rule) continue;
    const hit = evaluateVersionAgainstRule(dep.ver, rule);
    if (hit && !seenCargoHits.has(hit)) {
      seenCargoHits.add(hit);
      hits.push(hit);
    }
  }

  if (hits.length > 0) {
    return [
      {
        id: 'security.cve-watchlist',
        category: 'Security',
        severity: 'fail',
        message: `CVE watchlist hit(s): ${hits.join('; ')}`,
        fix: 'Upgrade affected packages (see .claude/skills/security-baseline/cve-watchlist.md).',
      },
    ];
  }

  return [
    {
      id: 'security.cve-watchlist',
      category: 'Security',
      severity: 'ok',
      message: 'No Dec 2026 CVE watchlist violations detected in project manifests/lockfiles',
    },
  ];
}

function checkFrontendHealth(projectDir: string): DoctorCheck[] {
  const checks: DoctorCheck[] = [];
  let stack: string | undefined;
  let frontend: string | undefined;
  const activeCfg = join(projectDir, '.claude', 'config', 'active-project.json');
  if (existsSync(activeCfg)) {
    try {
      const cfg = JSON.parse(readFileSync(activeCfg, 'utf8')) as { stack?: string; frontend?: string };
      stack = cfg.stack;
      frontend = cfg.frontend;
    } catch { /* ignore */ }
  }

  if (!hasFrontendLayout(projectDir, frontend, stack)) return checks;

  const missingDs: string[] = [];
  if (!existsSync(join(projectDir, DESIGN_SYSTEM_SKILL_REL))) {
    missingDs.push(DESIGN_SYSTEM_SKILL_REL);
  }
  for (const rel of DESIGN_SYSTEM_MIRROR_RELS) {
    if (!existsSync(join(projectDir, rel))) missingDs.push(rel);
  }

  if (missingDs.length > 0) {
    checks.push({
      id: 'frontend.design-system',
      category: 'Frontend',
      severity: 'warn',
      message: `design-system skill missing in ${missingDs.length} target(s): ${missingDs.join(', ')}`,
      fix: 'Run `npx start-vibing-stacks migrate --apply` to seed/mirror design-system across Claude, .agents, Grok, and Kimi.',
    });
  } else {
    checks.push({
      id: 'frontend.design-system',
      category: 'Frontend',
      severity: 'ok',
      message: 'design-system skill present and mirrored across Claude, .agents, Grok, and Kimi',
    });
  }

  const pkgJson = join(projectDir, 'package.json');
  if (existsSync(pkgJson)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgJson, 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };

      const twVer = deps['tailwindcss'] ? semver.coerce(deps['tailwindcss']) : null;
      if (twVer && twVer.major >= 4 && (existsSync(join(projectDir, 'tailwind.config.js')) || existsSync(join(projectDir, 'tailwind.config.ts')))) {
        checks.push({
          id: 'frontend.tailwind-v4-legacy-config',
          category: 'Frontend',
          severity: 'warn',
          message: 'Tailwind CSS 4 detected alongside legacy tailwind.config.{js,ts}',
          fix: 'Migrate tokens to CSS-first `@theme` (`npx @tailwindcss/upgrade@latest`) and remove tailwind.config.{js,ts} when no longer needed.',
        });
      }

      const ngVer = deps['@angular/core'] ? semver.coerce(deps['@angular/core']) : null;
      if (ngVer && ngVer.major < 19) {
        checks.push({
          id: 'frontend.angular-floor',
          category: 'Frontend',
          severity: 'warn',
          message: `Angular ${ngVer.version} is below the modern standalone+signals floor (>= 19.0.0)`,
          fix: 'Upgrade to Angular >= 19.2 (prefer 20/21) for standalone-by-default, Signals, and zoneless change detection.',
        });
      }
    } catch { /* ignore */ }
  }

  return checks;
}

export function runDoctor(projectDir: string, opts: DoctorOptions = {}): DoctorReport {
  if (opts.wake) {
    const checks = checkWakeChannels(projectDir, opts.wakeOverrides);
    const counts = {
      ok: checks.filter((c) => c.severity === 'ok').length,
      warn: checks.filter((c) => c.severity === 'warn').length,
      fail: checks.filter((c) => c.severity === 'fail').length,
    };
    const ok = counts.fail === 0 && (!opts.strict || counts.warn === 0);
    return { projectDir, ok, counts, checks };
  }

  const sourceRepository = isSvsSourceRepository(projectDir);
  const checks: DoctorCheck[] = sourceRepository
    ? [
        ...checkSourceRepository(projectDir),
        ...checkFrontendHealth(projectDir),
        ...checkLockfileCves(projectDir),
      ]
    : [
        ...checkSetupAndManifest(projectDir),
        ...checkClaudeAndAgentsMd(projectDir),
        ...checkSkillsSpec(projectDir),
        ...checkTargetsAndHooks(projectDir),
        ...checkMcpConfigs(projectDir),
        ...checkMultiInstanceBus(projectDir),
        ...checkFrontendHealth(projectDir),
        ...checkLockfileCves(projectDir),
      ];

  const counts = {
    ok: checks.filter((c) => c.severity === 'ok').length,
    warn: checks.filter((c) => c.severity === 'warn').length,
    fail: checks.filter((c) => c.severity === 'fail').length,
  };

  const ok = counts.fail === 0 && (!opts.strict || counts.warn === 0);
  return { projectDir, ok, counts, checks };
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines: string[] = [];
  lines.push('');
  lines.push(chalk.bold(`  SVS Doctor — ${report.projectDir}`));
  lines.push('');

  for (const c of report.checks) {
    const icon =
      c.severity === 'ok'
        ? chalk.green('✓')
        : c.severity === 'warn'
          ? chalk.yellow('!')
          : chalk.red('✗');
    const tag = chalk.dim(`[${c.category}]`.padEnd(16));
    lines.push(`  ${icon} ${tag} ${c.message}`);
    if (c.fix && c.severity !== 'ok') {
      lines.push(`      ${chalk.dim('→ ' + c.fix)}`);
    }
  }

  lines.push('');
  const summary =
    `  Summary: ${chalk.green(`${report.counts.ok} passed`)}, ` +
    `${chalk.yellow(`${report.counts.warn} warn`)}, ` +
    `${chalk.red(`${report.counts.fail} fail`)}`;
  lines.push(summary);
  lines.push('');
  return lines.join('\n');
}

// Keep unused statSync clean for future extension if needed
void statSync;
