#!/usr/bin/env node
/**
 * Start Vibing Stacks — CLI Entry Point
 *
 * Multi-stack AI-powered development workflow for Claude Code.
 * Detects project stack, validates requirements, and configures agents.
 */

import { spawnSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { join, basename, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';
import * as ui from './ui.js';
import { systemLang } from './i18n.js';
import { projectIsConfigured, reopenMenu } from './reopen.js';
import { runWizard } from './wizard.js';

const __cli_filename = fileURLToPath(import.meta.url);
const __cli_dirname = dirname(__cli_filename);
const CLI_ROOT = resolve(__cli_dirname, '..');
const PKG_VERSION: string = JSON.parse(readFileSync(join(CLI_ROOT, 'package.json'), 'utf8')).version;

// =============================================================================
// CLI Arguments
// =============================================================================

const args = process.argv.slice(2);
const SUBCOMMAND = args[0] && !args[0].startsWith('-') ? args[0] : null;
function parseFlagValue(flag: string): string | undefined {
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  if (eq) return eq.slice(flag.length + 1);
  const idx = args.indexOf(flag);
  if (idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('-')) return args[idx + 1];
  return undefined;
}

const FLAGS = {
  force: args.includes('--force'),
  noClaude: args.includes('--no-claude'),
  noMcp: args.includes('--no-mcp'),
  noInstall: args.includes('--no-install'),
  help: args.includes('--help') || args.includes('-h'),
  version: args.includes('--version') || args.includes('-v'),
  apply: args.includes('--apply'),
  forceHooks: args.includes('--force-hooks') || args.includes('--force-legacy'),
  /** Accepted so old scripts still parse. MOP is always installed. */
  withMemoryOptimization: args.includes('--with-memory-optimization'),
  skipUpdate: args.includes('--skip-update'),
  noLaunch: args.includes('--no-launch'),
  ci: args.includes('--ci'),
  strict: args.includes('--strict'),
  json: args.includes('--json'),
  wake: args.includes('--wake'),
  safe: args.includes('--safe'),
  target: parseFlagValue('--target'),
  project: parseFlagValue('--project'),
};

if (FLAGS.version) {
  console.log(PKG_VERSION);
  process.exit(0);
}

// Subcommand: mcp — local zero-dep stdio MCP server for multi-instance coordination.
// Runs BEFORE version-check so stdout stays 100% pure JSON-RPC 2.0.
if (SUBCOMMAND === 'mcp' && !FLAGS.help) {
  const projectDir = resolve(FLAGS.project || process.cwd());
  const localScript = join(projectDir, '.claude', 'hooks', 'svs-mcp.mjs');
  const bundledScript = join(CLI_ROOT, 'stacks', '_shared', 'hooks', 'svs-mcp.mjs');
  const scriptPath = existsSync(localScript) ? localScript : bundledScript;
  const mcpArgs = [scriptPath, '--project', projectDir];
  if (FLAGS.target) mcpArgs.push('--target', FLAGS.target);
  const res = spawnSync(process.execPath, mcpArgs, {
    cwd: projectDir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
    stdio: 'inherit',
  });
  process.exit(res.status ?? 0);
}

if (!FLAGS.help) {
  const { reexecIfRegistryIsNewer } = await import('./version-check.js');
  await reexecIfRegistryIsNewer(PKG_VERSION, args);
}

if (FLAGS.help) {
  console.log(ui.logo('en'));
  console.log(`
  ${chalk.bold('Usage:')}
    npx --yes start-vibing-stacks@latest [command] [options]

  ${chalk.bold('Commands:')}
    (default)         Setup or resume current project (BypassMode ON by default)
                      Claude: --dangerously-skip-permissions --permission-mode bypassPermissions
                      Codex:  --dangerously-bypass-approvals-and-sandbox --dangerously-bypass-hook-trust
                      Kimi:   --auto (Never Ask)
                      Grok:   --permission-mode bypassPermissions --always-approve --trust
    migrate           Compare installed vs bundled skill/agent/memory versions
                      Syncs AGENTS.md + .agents/skills + MCP + hooks (Claude/Kimi/Grok/Codex/Cursor)
                      --apply updates, then opens the launcher (TTY).
                      (npm publish alone does NOT update project .claude/)
    doctor | check    Offline health & CI drift check (skills spec, CLAUDE.md budget,
                      Cursor/Codex/Kimi/Grok MCP schemas, hooks parity, CVE watchlist)
                      Pass --wake for passive active-peer wake-up channel diagnostics.
    mcp               Start the zero-dep local stdio MCP server (svs-peers) exposing
                      list_peers, set_peer_role, notify_peer, ask_peer, reply_peer,
                      peer_locks, and peer_history over JSON-RPC 2.0.

  ${chalk.bold('Options:')}
    --force           Overwrite existing configuration (default command)
    --apply           Apply updates (migrate command)
    --target <id>     migrate/mcp: claude | kimi | grok | codex | cursor | all (default: all)
                      (migrate always prints TARGET STATUS)
    --project <dir>   mcp: explicit project root directory (defaults to cwd)
    --wake            doctor/check: diagnose native active peer wake channels across all 5 CLIs
    --ci              doctor/check: non-zero exit on errors (pair with --strict for warnings)
    --strict          doctor/check: treat warnings as failures
    --json            doctor/check: emit machine-readable JSON report
    --safe            Launch CLIs without BypassMode (or set SVS_BYPASS=0)
    --skip-update     Launch without auto migrate --apply (not recommended)
    --force-legacy    Overwrite legacy hooks (no @sv-version) AND legacy commands
                      (no version: frontmatter) — each gets a timestamped .bak
    --force-hooks     Alias for --force-legacy (kept for back-compat)
    --no-claude       Skip Claude Code installation
    --no-mcp          Skip MCP server selection
    --no-install      Skip dependency installation
    --with-memory-optimization
                      Ignored. The Memory Optimization Pipeline is always installed.
    --no-launch       After migrate --apply, exit instead of opening the launcher
    --help, -h        Show this help
    --version, -v     Show version

  ${chalk.bold('Supported Stacks:')}
    🐘 PHP 8.3+       Laravel 13 + Precompiled React SPA + Axios API / Octane
    📦 Node.js/TS     Next.js 16, Fastify, tRPC, Tailwind v4
    🐍 Python 3.13+   FastAPI, Django 6, Local Scripts
    🦀 Rust Native    Cargo Workspace, Tokio, Axum, Tauri v2, Ratatui, SQLite/SQLx, xtask
    📱 Expo SDK 58    React Native 0.88, Expo Router, sqlite-vec
    📲 iOS Native     SwiftUI, UIKit, Simulator, App Attest, Secure Enclave, APNs
    🤖 Android Native Kotlin 2.1+, Jetpack Compose M3, Room/SQLDelight, Play Integrity, StrongBox
    🍎 macOS          SwiftUI, AppKit/UIKit, Metal 4, MLX, GRDB + sqlite-vec
  `);
  process.exit(0);
}

// Subcommand: doctor / check — fast offline health & CI drift validator
if (SUBCOMMAND === 'doctor' || SUBCOMMAND === 'check') {
  const { runDoctor, formatDoctorReport } = await import('./doctor.js');
  const report = runDoctor(process.cwd(), {
    strict: FLAGS.strict,
    ci: FLAGS.ci,
    json: FLAGS.json,
    wake: FLAGS.wake,
  });
  if (FLAGS.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatDoctorReport(report));
  }
  process.exit(report.ok ? 0 : 1);
}

// Subcommand: migrate — apply then fall through to main() launcher (TTY)
if (SUBCOMMAND === 'migrate') {
  const { runMigrate } = await import('./migrate.js');
  const { parseMigrateTarget } = await import('./targets/index.js');
  const migrateDir = process.cwd();
  if (FLAGS.withMemoryOptimization) {
    ui.info('MOP is always installed. --with-memory-optimization does nothing.');
  }
  await runMigrate(migrateDir, {
    apply: FLAGS.apply,
    forceHooks: FLAGS.forceHooks,
    target: parseMigrateTarget(FLAGS.target),
  });
  const configured = projectIsConfigured(migrateDir);
  const interactive =
    Boolean(process.stdin.isTTY) && process.env['CI'] !== 'true' && process.env['CI'] !== '1';
  const resumeAfter = FLAGS.apply && configured && interactive && !FLAGS.noLaunch;
  if (!resumeAfter) {
    process.exit(0);
  }
}

async function main(): Promise<void> {
  const lang = systemLang();
  console.log(ui.logo(lang));

  const projectDir = process.cwd();
  const projectName = basename(projectDir);
  let configured = projectIsConfigured(projectDir) && !FLAGS.force;
  let autoApply = SUBCOMMAND === 'migrate' && FLAGS.apply;
  let forceSetup = FLAGS.force;

  while (true) {
    if (configured) {
      const { isBypassEnabled } = await import('./targets/index.js');
      const next = await reopenMenu({
        projectDir,
        projectName,
        lang,
        autoApply,
        skipUpdate: FLAGS.skipUpdate,
        forceHooks: FLAGS.forceHooks,
        noClaude: FLAGS.noClaude,
        pkgVersion: PKG_VERSION,
        bypass: FLAGS.safe ? false : isBypassEnabled(),
      });
      autoApply = false;
      if (next === 'exit') return;
      forceSetup = true;
    }

    const result = await runWizard({
      projectDir,
      projectName,
      lang,
      canBack: configured,
      force: forceSetup,
      noClaude: FLAGS.noClaude,
      noMcp: FLAGS.noMcp,
      noInstall: FLAGS.noInstall,
    });
    if (result === 'back' || result === 'exit') {
      if (result === 'exit') return;
      continue;
    }
    configured = projectIsConfigured(projectDir);
    forceSetup = false;
    if (!configured) return;
  }
}

main().catch((err) => {
  if (err && typeof err === 'object' && 'name' in err && err.name === 'ExitPromptError') {
    process.exit(0);
  }
  ui.error(`Unexpected error: ${err}`);
  process.exit(1);
});
