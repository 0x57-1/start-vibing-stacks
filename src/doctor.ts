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
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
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
  isMysqlMissingEnv,
  mcpExportNeedsUpdate,
  packageManifestNeedsUpdate,
  recentChangesDrifted,
} from './targets/index.js';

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

export interface DoctorOptions {
  strict?: boolean;
  json?: boolean;
  ci?: boolean;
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
      const parsed = JSON.parse(readFileSync(kimiMcp, 'utf8')) as { mcpServers?: Record<string, unknown> };
      const count = parsed?.mcpServers ? Object.keys(parsed.mcpServers).length : 0;
      checks.push({
        id: 'mcp.kimi',
        category: 'MCP',
        severity: 'ok',
        message: `.kimi-code/mcp.json valid (${count} server(s))`,
      });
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

  if (corruptSessions > 0 || badHandoffs > 0) {
    checks.push({
      id: 'bus.integrity',
      category: 'Multi-Instance',
      severity: 'warn',
      message: `.claude/state/ has ${corruptSessions} corrupt session(s) and ${badHandoffs} malformed handoff line(s)`,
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
  return checks;
}

interface CveRule {
  pkg: string;
  minVersion?: string;
  majorMin?: Record<number, string>;
  banned?: boolean;
  advisory: string;
}

const JS_CVE_RULES: CveRule[] = [
  { pkg: 'react', minVersion: '19.3.1', advisory: 'React RSC CVE floor (>= 19.3.1)' },
  { pkg: 'axios', minVersion: '1.21.0', advisory: 'Axios Nov 2026 wave floor (>= 1.21.0)' },
  { pkg: 'next', majorMin: { 16: '16.4.5', 15: '15.5.29' }, advisory: 'Next.js Dec 2026 security floor' },
  { pkg: 'react-router', majorMin: { 7: '7.13.2' }, advisory: 'react-router 7 XSS floor (>= 7.13.2)' },
  { pkg: 'react-router-dom', majorMin: { 7: '7.13.2' }, advisory: 'react-router-dom 7 XSS floor (>= 7.13.2)' },
  { pkg: 'vite', majorMin: { 6: '6.3.4' }, advisory: 'Vite 6 dev-server fs.deny floor (>= 6.3.4)' },
  { pkg: '@fastify/jwt', minVersion: '10.2.5', advisory: '@fastify/jwt GHSA-j4cx/9x4w/f5gh (>= 10.2.5)' },
  { pkg: 'expo-jwt', banned: true, advisory: 'expo-jwt CVE-2026-143977 (never enforce authz client-side; pin >= 1.8.3 if decoding)' },
];

const PHP_CVE_RULES: CveRule[] = [
  { pkg: 'laravel/framework', majorMin: { 13: '13.43.0', 12: '12.73.0' }, advisory: 'Laravel Nov 2026 security floor' },
  { pkg: 'laravel/passport', majorMin: { 13: '13.7.1' }, advisory: 'Laravel Passport CVE-2026-39976 (>= 13.7.1)' },
  { pkg: 'livewire/livewire', majorMin: { 3: '3.8.3', 4: '4.3.4' }, advisory: 'Livewire CVE-2026-81887 DOM XSS floor' },
];

const PY_CVE_RULES: CveRule[] = [
  { pkg: 'fastapi', minVersion: '0.163.2', advisory: 'FastAPI GHSA-f56c-v883-vx8r (>= 0.163.2)' },
  { pkg: 'starlette', minVersion: '1.3.1', advisory: 'Starlette floor (>= 1.3.1)' },
  { pkg: 'django', majorMin: { 6: '6.1.4', 5: '5.2.20' }, advisory: 'Django Dec 2026 security floor' },
  { pkg: 'pyjwt', minVersion: '2.14.0', advisory: 'PyJWT CVE-2026-102268 (>= 2.14.0)' },
  { pkg: 'cryptography', minVersion: '51.0.0', advisory: 'cryptography GHSA-537c-gmf6-5ccf + PQC (>= 51.0.0)' },
  { pkg: 'python-jose', banned: true, advisory: 'python-jose CVE-2026-120459 (unmaintained; migrate to PyJWT >= 2.14.0)' },
];

function evaluateVersionAgainstRule(versionRaw: string, rule: CveRule): string | null {
  if (rule.banned) return `${rule.pkg}@${versionRaw} — ${rule.advisory}`;
  const coerced = semver.coerce(versionRaw);
  if (!coerced) return null;
  if (rule.majorMin) {
    const floor = rule.majorMin[coerced.major];
    if (floor && semver.lt(coerced, floor)) {
      return `${rule.pkg}@${coerced.version} < ${floor} (${rule.advisory})`;
    }
    return null;
  }
  if (rule.minVersion && semver.lt(coerced, rule.minVersion)) {
    return `${rule.pkg}@${coerced.version} < ${rule.minVersion} (${rule.advisory})`;
  }
  return null;
}

function checkLockfileCves(projectDir: string): DoctorCheck[] {
  const hits: string[] = [];

  // Node.js (package-lock.json preferred, fallback package.json)
  const pkgLock = join(projectDir, 'package-lock.json');
  const pkgJson = join(projectDir, 'package.json');
  const jsVersions = new Map<string, string>();

  if (existsSync(pkgLock)) {
    try {
      const lock = JSON.parse(readFileSync(pkgLock, 'utf8')) as {
        packages?: Record<string, { version?: string }>;
        dependencies?: Record<string, { version?: string }>;
      };
      if (lock.packages) {
        for (const [k, v] of Object.entries(lock.packages)) {
          if (!v?.version || !k.startsWith('node_modules/')) continue;
          const pkgName = k.slice('node_modules/'.length);
          if (!pkgName.includes('node_modules/')) jsVersions.set(pkgName, v.version);
        }
      } else if (lock.dependencies) {
        for (const [k, v] of Object.entries(lock.dependencies)) {
          if (v?.version) jsVersions.set(k, v.version);
        }
      }
    } catch {}
  } else if (existsSync(pkgJson)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgJson, 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      for (const [k, v] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
        jsVersions.set(k, v);
      }
    } catch {}
  }

  for (const rule of JS_CVE_RULES) {
    const ver = jsVersions.get(rule.pkg);
    if (!ver) continue;
    const hit = evaluateVersionAgainstRule(ver, rule);
    if (hit) hits.push(hit);
  }

  // PHP (composer.lock)
  const composerLock = join(projectDir, 'composer.lock');
  if (existsSync(composerLock)) {
    try {
      const lock = JSON.parse(readFileSync(composerLock, 'utf8')) as {
        packages?: Array<{ name?: string; version?: string }>;
      };
      const phpMap = new Map<string, string>();
      for (const p of lock.packages || []) {
        if (p.name && p.version) phpMap.set(p.name.toLowerCase(), p.version);
      }
      for (const rule of PHP_CVE_RULES) {
        const ver = phpMap.get(rule.pkg);
        if (!ver) continue;
        const hit = evaluateVersionAgainstRule(ver, rule);
        if (hit) hits.push(hit);
      }
    } catch {}
  }

  // Python (requirements.txt and pyproject.toml)
  const pyDeps: Array<{ name: string; ver: string }> = [];
  const reqTxt = join(projectDir, 'requirements.txt');
  if (existsSync(reqTxt)) {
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
    } catch {}
  }
  const seenPyHits = new Set<string>();
  for (const dep of pyDeps) {
    const rule = PY_CVE_RULES.find((r) => r.pkg === dep.name);
    if (!rule) continue;
    if (!rule.banned && dep.ver === '0.0.0') continue;
    const hit = evaluateVersionAgainstRule(dep.ver, rule);
    if (hit && !seenPyHits.has(hit)) {
      seenPyHits.add(hit);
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
  const checks: DoctorCheck[] = [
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
