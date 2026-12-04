/**
 * Start Vibing Stacks — Terminal UI
 *
 * Open-right panel chrome (`┃` / `┌─` / `│` / `└─`) with ANSI-safe width math
 * (`visLen` + `padVis`). Avoids right-side box borders so emojis never misalign
 * across macOS Terminal, iTerm2, Ghostty, Cursor, or GitHub web rendering.
 */

import { readFileSync } from 'fs';
import { join, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';
import type { Lang } from './i18n.js';
import { messages } from './i18n.js';

const __ui_filename = fileURLToPath(import.meta.url);
const __ui_dirname = dirname(__ui_filename);
const VERSION: string = JSON.parse(
  readFileSync(join(resolve(__ui_dirname, '..'), 'package.json'), 'utf8')
).version;

/** Terminal columns. Emoji count as 2. ANSI codes count as 0. */
export function visLen(value: string): number {
  const plain = value.replace(/\u001b\[[0-9;]*m/g, '');
  let n = 0;
  for (const ch of plain) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp === 0xfe0f || cp === 0x200d) continue;
    const wide =
      cp >= 0x1100 &&
      (cp >= 0x1f300 ||
        (cp >= 0x2600 && cp <= 0x27bf) ||
        cp === 0x2b50 ||
        cp === 0x26a1 ||
        cp === 0x231a ||
        cp === 0x231b);
    n += wide ? 2 : 1;
  }
  return n;
}

function padVis(value: string, width: number): string {
  const gap = width - visLen(value);
  return gap > 0 ? value + ' '.repeat(gap) : value;
}

function clipVis(text: string, maxCols: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (maxCols <= 1) return '';
  if (visLen(clean) <= maxCols) return clean;
  let out = '';
  let used = 0;
  for (const ch of clean) {
    const w = visLen(ch);
    if (used + w > maxCols - 1) break;
    out += ch;
    used += w;
  }
  return `${out.trimEnd()}…`;
}

function termWidth(): number {
  const cols = process.stdout.columns || 90;
  return Math.max(54, Math.min(cols - 4, 96));
}

function openPanel(heading: string, lines: string[], colorHex = '#9F7AEA'): string {
  const edge = chalk.hex(colorHex);
  const ruleLen = Math.min(54, Math.max(40, termWidth() - 6));
  const out = ['', `  ${edge('┌─')} ${heading}`];
  for (const line of lines) {
    out.push(`  ${edge('│')}  ${line}`);
  }
  out.push(`  ${edge('└' + '─'.repeat(ruleLen))}`, '');
  return out.join('\n');
}

/** Compact, crisp banner shown on startup and Home (open-right — emoji-safe). */
export function logo(lang: Lang = 'en'): string {
  const bar = chalk.hex('#9F7AEA')('┃');
  const title =
    chalk.hex('#FF6B6B').bold('⚡') +
    ' ' +
    chalk.bold.white('START VIBING STACKS') +
    '  ' +
    chalk.dim(`v${VERSION}`);
  const stacks =
    chalk.hex('#FF8E53')('🐘 PHP') +
    chalk.dim(' · ') +
    chalk.hex('#48BB78')('📦 Node') +
    chalk.dim(' · ') +
    chalk.hex('#4299E1')('🐍 Python') +
    chalk.dim(' · ') +
    chalk.hex('#A0AEC0')('📱 Expo') +
    chalk.dim(' · ') +
    chalk.hex('#F6AD55')('🍎 macOS');
  const foot = chalk.dim(messages(lang).tagline);
  return ['', `  ${bar} ${title}`, `  ${bar} ${stacks}`, `  ${bar} ${foot}`, ''].join('\n');
}

export function clearScreen(): void {
  process.stdout.write('\u001b[2J\u001b[3J\u001b[H');
}

/** Clean project status card on the Home screen. */
export function projectCard(opts: {
  name: string;
  summary?: string;
  statusText: string;
  statusTone: 'ok' | 'warn';
  staleCli?: string;
  activeBadge?: string;
}): void {
  const dot = opts.statusTone === 'ok' ? chalk.green('●') : chalk.yellow('●');
  const status = opts.statusTone === 'ok' ? chalk.green(opts.statusText) : chalk.yellow(opts.statusText);
  const headRight = opts.activeBadge ? `  ${chalk.dim('·')}  ${chalk.green('●')} ${chalk.dim(opts.activeBadge)}` : '';
  const heading = `${chalk.bold.white(opts.name)}${headRight}`;
  const lines: string[] = [];
  if (opts.summary) lines.push(chalk.dim(opts.summary));
  lines.push(`${dot} ${status}`);
  if (opts.staleCli) lines.push(chalk.yellow(`↑ CLI ${opts.staleCli}`));
  console.log(openPanel(heading, lines, '#4A5568'));
}

/** Compact header above the unified session picker. */
export function sessionFrame(heading: string, project: string, subtitle?: string): void {
  const titleLine = `${chalk.bold.white(heading)}  ${chalk.dim('·')}  ${chalk.cyan(project)}`;
  const lines = subtitle ? [chalk.dim(subtitle)] : [];
  console.log(openPanel(titleLine, lines, '#9F7AEA'));
}

export interface SessionPickerRow {
  title: string;
  age: string;
  prompt: string;
  active: boolean;
}

/**
 * Single-line columnar session row for inquirer `list` — eliminates the
 * duplicated board+picker layout and fits cleanly on any terminal width.
 */
export function formatSessionChoice(row: SessionPickerRow): string {
  const maxCols = termWidth() - 4; // room for inquirer cursor `❯ `
  const dot = row.active ? chalk.green('●') : chalk.dim('○');
  const ageStr = row.active ? chalk.green(row.age.padStart(5, ' ')) : chalk.dim(row.age.padStart(5, ' '));

  const titleWidth = Math.min(34, Math.max(22, Math.floor(maxCols * 0.42)));
  const titleClipped = clipVis(row.title, titleWidth);
  const titleStyled = row.active
    ? chalk.bold.white(padVis(titleClipped, titleWidth))
    : chalk.white(padVis(titleClipped, titleWidth));

  const used = 3 + titleWidth + 2 + 5; // `●  <title>  <age>`
  const rem = maxCols - used - 3;
  // Don't repeat the prompt when the title was derived directly from it
  const sameAsTitle =
    row.prompt &&
    row.title &&
    row.prompt.toLowerCase().startsWith(row.title.replace(/…$/, '').slice(0, 24).toLowerCase());
  if (rem >= 14 && row.prompt && !sameAsTitle) {
    const promptClipped = clipVis(row.prompt, rem - 2);
    return `${dot}  ${titleStyled}  ${ageStr}   ${chalk.dim(`"${promptClipped}"`)}`;
  }
  return `${dot}  ${titleStyled}  ${ageStr}`;
}

export function receipt(title: string, lines: string[]): void {
  console.log(chalk.hex('#68D391').bold(`  ${title}`));
  for (const line of lines) console.log(`    ${chalk.hex('#68D391')('·')}  ${line}`);
  console.log('');
}

export interface SessionCard {
  title: string;
  meta: string;
  prompt: string;
}

/** Legacy helper kept for back-compat if imported elsewhere. */
export function sessionBoard(rows: SessionCard[]): void {
  const rule = chalk.hex('#4A5568')('      ┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈');
  rows.forEach((row, index) => {
    const n = chalk.hex('#9F7AEA')(String(index + 1).padStart(2, ' '));
    console.log(`  ${n}  ${chalk.bold(row.title)}`);
    console.log(chalk.dim(`      ${row.meta}`));
    if (row.prompt) console.log(`      ${chalk.hex('#A0AEC0')(row.prompt)}`);
    if (index < rows.length - 1) console.log(rule);
  });
  console.log('');
}

export function header(text: string): void {
  const accent = chalk.hex('#38B2AC');
  const trail = Math.max(8, Math.min(48, termWidth() - 8) - visLen(text) - 4);
  console.log(`\n  ${accent('──')} ${chalk.bold.white(text)} ${accent('─'.repeat(trail))}\n`);
}

export function success(text: string): void {
  console.log(chalk.green('  ✅ ') + text);
}

export function warn(text: string): void {
  console.log(chalk.yellow('  ⚠️  ') + text);
}

export function error(text: string): void {
  console.log(chalk.red('  ❌ ') + text);
}

export function info(text: string): void {
  console.log(chalk.blue('  ℹ️  ') + text);
}

export function step(n: number, total: number, text: string): void {
  console.log(chalk.dim(`  [${n}/${total}]`) + ' ' + text);
}

export function configSummary(config: Record<string, string>, title = 'Project Configuration'): void {
  const entries = Object.entries(config);
  const keyWidth = Math.max(10, ...entries.map(([k]) => visLen(k) + 1));
  const lines = entries.map(([k, v]) => `${chalk.dim(padVis(`${k}:`, keyWidth))}  ${v}`);
  console.log(openPanel(chalk.bold.white(`📋 ${title}`), lines, '#38B2AC'));
}
