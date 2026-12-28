/**
 * Menu for a project that already has a setup.
 * Opening an agent enters a unified, single-list session picker (most recent first).
 */

import inquirer from 'inquirer';
import chalk from 'chalk';
import ora from 'ora';
import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import * as ui from './ui.js';
import { BACK, messages, shortAge, type Lang } from './i18n.js';
import { listPastSessions } from './sessions.js';
import type { QuietMigrateResult } from './migrate.js';

const KNOWN: Record<string, string> = {
  php: 'PHP',
  nodejs: 'Node.js',
  python: 'Python',
  rust: 'Rust Native',
  'react-native': 'Expo',
  ios: 'iOS Native',
  android: 'Android Native',
  macos: 'macOS',
  mysql: 'MySQL',
  postgresql: 'PostgreSQL',
  sqlite: 'SQLite',
  mongodb: 'MongoDB',
  swiftdata: 'SwiftData',
  coredata: 'Core Data',
  room: 'Room',
  sqldelight: 'SQLDelight',
  datastore: 'Proto DataStore',
  'laravel-octane': 'Laravel Octane',
  laravel: 'Laravel',
  nextjs: 'Next.js',
  fastapi: 'FastAPI',
  django: 'Django',
  'workspace-daemon': 'Cargo Workspace / Tokio',
  axum: 'Axum',
  actix: 'Actix Web',
  tonic: 'Tonic gRPC',
  'cli-tui': 'CLI / TUI',
  ratatui: 'Ratatui TUI',
  'tauri-v2': 'Tauri v2',
  'swiftui-uikit': 'SwiftUI + UIKit',
  'compose-m3': 'Jetpack Compose + M3',
  'swiftui-appkit': 'SwiftUI + AppKit',
  'expo-tabs': 'Expo Tabs',
  'expo-auth-panel': 'Expo Auth Panel',
};

function countActivePeerSessions(projectDir: string): number {
  const dir = join(projectDir, '.claude', 'state', 'sessions');
  if (!existsSync(dir)) return 0;
  let count = 0;
  try {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const rec = JSON.parse(readFileSync(join(dir, file), 'utf8')) as { lastSeenAt?: string };
        const ts = rec.lastSeenAt ? Date.parse(rec.lastSeenAt) : 0;
        if (!Number.isNaN(ts) && Date.now() - ts < 180 * 1000) count += 1;
      } catch {}
    }
  } catch {}
  return count;
}

export async function reopenMenu(opts: {
  projectDir: string;
  projectName: string;
  lang: Lang;
  autoApply: boolean;
  skipUpdate: boolean;
  forceHooks: boolean;
  noClaude: boolean;
  pkgVersion: string;
  bypass?: boolean;
}): Promise<'reconfig' | 'exit'> {
  const copy = messages(opts.lang);
  let existing: { name?: string; stack?: string; framework?: string; database?: string; frontend?: string } = {};
  try {
    existing = JSON.parse(
      readFileSync(join(opts.projectDir, '.claude', 'config', 'active-project.json'), 'utf8')
    );
  } catch {
    existing = {};
  }

  const labelOf = (id: unknown) => {
    if (typeof id !== 'string' || !id || id === 'none') return '';
    return KNOWN[id] || id;
  };
  const projectLabel = existing.name || opts.projectName;
  const summaryParts = [labelOf(existing.stack), labelOf(existing.framework), labelOf(existing.database)];
  const feLabel = labelOf(existing.frontend);
  if (feLabel && !summaryParts.includes(feLabel)) summaryParts.push(feLabel);
  const summary = summaryParts.filter(Boolean).join(' · ');

  const receiptLines = (quiet: QuietMigrateResult): string[] => {
    const lines = [...quiet.lines];
    if (quiet.failed > 0) lines.unshift(copy.loadFailed(quiet.failed));
    if (lines.length === 0) lines.push(copy.nothingNew);
    return lines;
  };

  let autoApply = opts.autoApply;
  let bypassMode = opts.bypass !== false;
  let bannerNotice: { kind: 'info' | 'warn'; text: string } | null = null;
  let lastReceipt: string[] | null = null;
  const icons: Record<string, string> = { claude: '🟠', kimi: '🌙', grok: '⚡', codex: '🟢' };
  const products: Record<string, string> = {
    claude: 'Claude',
    kimi: 'Kimi',
    grok: 'Grok',
    codex: 'Codex',
  };

  while (true) {
    const { planMigration } = await import('./migrate.js');
    const pending = planMigration(opts.projectDir, { apply: false }).filter(
      (it) => it.status === 'outdated' || it.status === 'missing'
    );
    const { availableLaunchTargets, launchTarget, countPendingTargetUpdates, syncTargets } =
      await import('./targets/index.js');
    const pendingTotal = pending.length + countPendingTargetUpdates(opts.projectDir);

    if (autoApply && pendingTotal > 0 && !opts.skipUpdate) {
      ui.info(copy.applying);
      const { runMigrate } = await import('./migrate.js');
      await runMigrate(opts.projectDir, { apply: true, forceHooks: opts.forceHooks });
      autoApply = false;
      continue;
    }
    autoApply = false;

    const { checkCliFreshness } = await import('./version-check.js');
    const cliFresh = await checkCliFreshness(opts.pkgVersion);
    const activePeers = countActivePeerSessions(opts.projectDir);

    ui.clearScreen();
    console.log(ui.logo(opts.lang));
    ui.projectCard({
      name: projectLabel,
      summary,
      statusText: pendingTotal > 0 ? copy.updates(pendingTotal) : copy.upToDate,
      statusTone: pendingTotal > 0 ? 'warn' : 'ok',
      staleCli: cliFresh.stale && cliFresh.latest ? `${opts.pkgVersion} → ${cliFresh.latest}` : undefined,
      activeBadge: activePeers > 0 ? copy.activeNow(activePeers) : undefined,
    });

    if (lastReceipt) {
      ui.receipt(copy.updatedTitle, lastReceipt);
      lastReceipt = null;
    }
    if (bannerNotice) {
      if (bannerNotice.kind === 'warn') ui.warn(bannerNotice.text);
      else ui.info(bannerNotice.text);
      console.log('');
      bannerNotice = null;
    }

    const modeBadge = bypassMode
      ? chalk.green('⚡ BypassMode')
      : chalk.yellow('🛡️ Safe');
    const launchChoices = availableLaunchTargets()
      .filter((t) => !(t.id === 'claude' && opts.noClaude))
      .map((t) => ({
        name: `${icons[t.id] || '🚀'}  ${copy.open(products[t.id] || t.label)}  ${chalk.dim(`(${bypassMode ? t.bypassSummary : t.safeArgs.join(' ') || 'default'})`)}`,
        value: `launch:${t.id}`,
      }));
    if (launchChoices.length === 0) ui.warn(copy.noAgent);

    const bypassToggleChoice = {
      name: `${bypassMode ? '⚡' : '🛡️'}  ${opts.lang === 'pt' ? 'Modo:' : 'Mode:'} ${modeBadge}  ${chalk.dim(opts.lang === 'pt' ? '(alternar)' : '(toggle)')}`,
      value: 'toggle-bypass',
    };

    const updateChoice = {
      name: pendingTotal > 0 ? `📦  ${chalk.yellow(copy.update(pendingTotal))}` : `📦  ${copy.update(0)}`,
      value: 'migrate',
    };

    const menuChoices: Array<{ name: string; value: string } | InstanceType<typeof inquirer.Separator>> = [
      ...(pendingTotal > 0 ? [updateChoice, new inquirer.Separator()] : []),
      ...launchChoices,
      ...(launchChoices.length > 0 ? [new inquirer.Separator(), bypassToggleChoice] : []),
      ...(pendingTotal > 0 ? [] : [updateChoice]),
      { name: `🔄  ${copy.reconfig}`, value: 'reconfig' },
      { name: `✕   ${chalk.dim(copy.exit)}`, value: 'exit' },
    ];

    const { action } = await inquirer.prompt([
      {
        type: 'select',
        name: 'action',
        message: copy.ask,
        loop: false,
        pageSize: Math.min(menuChoices.length, 12),
        choices: menuChoices,
      },
    ]);

    if (action === 'migrate') {
      const spin = ora({ text: copy.applying, color: 'cyan' }).start();
      const { runMigrateQuiet } = await import('./migrate.js');
      let quiet: QuietMigrateResult = { files: 0, targets: 0, fresh: true, failed: 0, lines: [] };
      try {
        quiet = await runMigrateQuiet(opts.projectDir, {
          apply: true,
          forceHooks: opts.forceHooks,
        });
      } finally {
        spin.stop();
      }
      lastReceipt = receiptLines(quiet);
      continue;
    }
    if (action === 'toggle-bypass') {
      bypassMode = !bypassMode;
      continue;
    }
    if (action === 'exit') return 'exit';
    if (action === 'reconfig') {
      ui.info(copy.reconfiguring);
      console.log('');
      return 'reconfig';
    }
    if (typeof action !== 'string' || !action.startsWith('launch:')) continue;

    const targetId = action.slice('launch:'.length) as 'claude' | 'kimi' | 'grok' | 'codex';
    if (cliFresh.stale && cliFresh.latest && !opts.skipUpdate) {
      const { go } = await inquirer.prompt([
        {
          type: 'select',
          name: 'go',
          message: copy.staleAsk,
          loop: false,
          choices: [
            { name: copy.openAnyway, value: 'yes' },
            new inquirer.Separator(),
            { name: `↩  ${copy.back}`, value: BACK },
          ],
        },
      ]);
      if (go === BACK) continue;
    }

    let changed: string[] = [];
    if (!opts.skipUpdate && pendingTotal > 0) {
      const spin = ora({ text: copy.applying, color: 'cyan' }).start();
      const { runMigrateQuiet } = await import('./migrate.js');
      let quiet: QuietMigrateResult = { files: 0, targets: 0, fresh: true, failed: 0, lines: [] };
      try {
        quiet = await runMigrateQuiet(opts.projectDir, {
          apply: true,
          forceHooks: opts.forceHooks,
          target: 'all',
        });
      } finally {
        spin.stop();
      }
      changed = receiptLines(quiet);
    } else if (targetId === 'kimi' || targetId === 'grok' || targetId === 'codex') {
      syncTargets(opts.projectDir, {
        updateIfNeeded: true,
        migrateTarget: targetId,
        forceHooksExport: true,
        forceKimiLocal: targetId === 'kimi',
        forceGrokSkills: targetId === 'grok',
        forceGrokAgents: targetId === 'grok',
        forceAgentsSkills: targetId === 'codex',
        forceMcp: true,
      });
    }

    const past = await listPastSessions(opts.projectDir, targetId);
    const activeCount = past.filter((p) => p.active).length;
    const subParts = [summary, activeCount > 0 ? copy.activeNow(activeCount) : '', copy.sessionsHint].filter(Boolean);

    ui.clearScreen();
    ui.sessionFrame(
      `${icons[targetId] || '🚀'} ${products[targetId] || targetId}`,
      projectLabel,
      subParts.join('  ·  ')
    );
    if (changed.length > 0) ui.receipt(copy.updatedTitle, changed);

    const sessionChoices: Array<{ name: string; value: string } | InstanceType<typeof inquirer.Separator>> = [
      {
        name: `${chalk.hex('#68D391').bold('＋')}  ${chalk.bold.white(copy.newSession)}  ${chalk.dim(`(${copy.sessionNow})`)}`,
        value: '',
      },
    ];

    if (past.length > 0) {
      sessionChoices.push(new inquirer.Separator());
      for (const row of past) {
        sessionChoices.push({
          name: ui.formatSessionChoice({
            title: row.title || copy.untitled,
            age: shortAge(row.at, opts.lang),
            prompt: row.lastPrompt,
            active: row.active,
          }),
          value: row.id,
        });
      }
    } else {
      console.log(chalk.dim(`  ${copy.noSessions}\n`));
    }

    sessionChoices.push(new inquirer.Separator(), { name: `↩  ${chalk.dim(copy.back)}`, value: BACK });

    const maxPage = Math.max(10, Math.min(sessionChoices.length, (process.stdout.rows || 28) - 9));
    const { session } = await inquirer.prompt([
      {
        type: 'select',
        name: 'session',
        message: copy.sessions,
        loop: false,
        pageSize: maxPage,
        choices: sessionChoices,
      },
    ]);
    if (session === BACK) continue;

    const resumeId = session || undefined;
    const product = products[targetId] || targetId;
    const result = launchTarget(opts.projectDir, targetId, resumeId, { bypass: bypassMode });
    bannerNotice = result.ok
      ? { kind: 'info', text: copy.ended(product) }
      : { kind: 'warn', text: copy.failed(product) };
  }
}

export function projectIsConfigured(projectDir: string): boolean {
  return existsSync(join(projectDir, '.claude', 'config', 'active-project.json'));
}
