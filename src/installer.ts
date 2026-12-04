/**
 * Start Vibing Stacks — Dependency Installer & Validator
 *
 * Cross-platform environment detection and dependency validation across
 * macOS (Homebrew), Linux / WSL (apt, dnf, pacman, apk), and Windows
 * (winget, Chocolatey, Scoop).
 */

import { execSync, spawnSync } from 'child_process';
import * as semver from 'semver';
import ora from 'ora';
import * as ui from './ui.js';
import {
  adaptLinuxInstallCommand,
  commandExists,
  detectPlatform,
  resolveWindowsInstallCommand,
} from './platform.js';
import type { Requirement } from './types.js';

export interface ValidationResult {
  name: string;
  installed: boolean;
  version: string | null;
  meetsMinimum: boolean;
  minVersion: string;
}

/**
 * Get installed version of a tool (cross-platform; checks `python` fallback for `python3` on Windows).
 */
function getVersion(command: string, versionFlag: string, regex: string): string | null {
  const candidates =
    process.platform === 'win32' && command === 'python3' ? ['python3', 'python'] : [command];

  for (const bin of candidates) {
    try {
      const res = spawnSync(bin, [versionFlag], {
        encoding: 'utf8',
        timeout: 10000,
        shell: process.platform === 'win32',
        windowsHide: true,
      });
      const combined = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
      if (!combined) continue;
      const match = combined.match(new RegExp(regex));
      if (match?.[1]) return match[1];
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

/**
 * Install Homebrew on macOS
 */
function installHomebrew(): boolean {
  const spinner = ora('Installing Homebrew...').start();
  try {
    execSync(
      '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"',
      { stdio: 'inherit', timeout: 300000 }
    );
    spinner.succeed('Homebrew installed');
    return true;
  } catch {
    spinner.fail('Failed to install Homebrew');
    return false;
  }
}

/**
 * Install a dependency using the appropriate system command for macOS / Linux / Windows.
 */
function installDependency(req: Requirement): boolean {
  const env = detectPlatform();
  let cmd: string | null = null;

  if (env.isMac) {
    cmd = req.installCommand.macos || null;
  } else if (env.isWindows) {
    cmd = resolveWindowsInstallCommand(req.command, env.packageManager, req.installCommand.windows);
  } else {
    cmd = req.installCommand.linux
      ? adaptLinuxInstallCommand(req.installCommand.linux, env.packageManager)
      : null;
  }

  if (!cmd) {
    ui.warn(`No automatic installer for ${req.name} on ${env.label} — install manually (>= ${req.minVersion}).`);
    return false;
  }

  const spinner = ora(`Installing ${req.name} (${env.label})...`).start();
  try {
    execSync(cmd, { stdio: 'pipe', timeout: 300000 });
    spinner.succeed(`${req.name} installed`);
    return true;
  } catch {
    spinner.fail(`Failed to install ${req.name}`);
    ui.info(`Manual command: ${cmd}`);
    return false;
  }
}

/**
 * Validate all requirements for a stack
 */
export function validateRequirements(requirements: Requirement[]): ValidationResult[] {
  const results: ValidationResult[] = [];

  for (const req of requirements) {
    const version = getVersion(req.command, req.versionFlag, req.versionRegex);
    const installed = version !== null;
    let meetsMinimum = false;

    if (installed && version) {
      try {
        const cleaned = semver.coerce(version);
        const minCleaned = semver.coerce(req.minVersion);
        if (cleaned && minCleaned) {
          meetsMinimum = semver.gte(cleaned, minCleaned);
        }
      } catch {
        meetsMinimum = false;
      }
    }

    results.push({
      name: req.name,
      installed,
      version,
      meetsMinimum,
      minVersion: req.minVersion,
    });
  }

  return results;
}

/**
 * Auto-install missing or outdated requirements (OS-aware: macOS, Linux/WSL, Windows).
 */
export async function autoInstall(requirements: Requirement[]): Promise<boolean> {
  const env = detectPlatform();
  ui.header(`🔍 Validating Requirements (${env.label}${env.packageManager !== 'none' ? ` · ${env.packageManager}` : ''})`);

  // Ensure Homebrew on macOS
  if (env.isMac && env.packageManager !== 'brew') {
    ui.warn('Homebrew not found. Installing...');
    if (!installHomebrew()) {
      ui.error('Cannot proceed without Homebrew on macOS');
      return false;
    }
  }

  const results = validateRequirements(requirements);
  let allGood = true;

  for (const result of results) {
    if (result.installed && result.meetsMinimum) {
      ui.success(`${result.name} ${result.version} (>= ${result.minVersion})`);
    } else if (result.installed && !result.meetsMinimum) {
      ui.warn(`${result.name} ${result.version} is below minimum ${result.minVersion}`);
      const req = requirements.find((r) => r.name === result.name)!;
      if (!installDependency(req)) {
        allGood = false;
      }
    } else {
      ui.warn(`${result.name} not found`);
      const req = requirements.find((r) => r.name === result.name)!;
      if (!installDependency(req)) {
        allGood = false;
      }
    }
  }

  // Re-validate after installation
  if (!allGood) {
    console.log('');
    ui.info('Re-validating after installation...');
    const recheck = validateRequirements(requirements);
    allGood = recheck.every((r) => r.installed && r.meetsMinimum);

    if (!allGood) {
      const failing = recheck.filter((r) => !r.installed || !r.meetsMinimum);
      for (const f of failing) {
        ui.error(`${f.name}: ${f.installed ? `v${f.version} < ${f.minVersion}` : 'not found'}`);
      }
    }
  }

  return allGood;
}

/**
 * Install Composer using PHP 8.3+ (cross-platform: macOS, Linux, Windows).
 */
export async function installComposer(): Promise<boolean> {
  const composerVersion = getVersion('composer', '--version', '(\\d+\\.\\d+\\.\\d+)');
  if (composerVersion) {
    ui.success(`Composer ${composerVersion} already installed`);
    return true;
  }

  const env = detectPlatform();
  if (env.isWindows) {
    const winCmd = resolveWindowsInstallCommand('composer', env.packageManager);
    if (winCmd) {
      const spinner = ora(`Installing Composer (${env.packageManager})...`).start();
      try {
        execSync(winCmd, { stdio: 'pipe', timeout: 120000 });
        spinner.succeed('Composer installed');
        return true;
      } catch {
        spinner.fail('Failed to install Composer');
      }
    }
    ui.info('Manual install on Windows: https://getcomposer.org/Composer-Setup.exe');
    return false;
  }

  ui.warn('Composer not found. Installing via PHP...');

  const phpVersion = getVersion('php', '-v', 'PHP\\s+(\\d+\\.\\d+\\.\\d+)');
  if (!phpVersion) {
    ui.error('PHP not found. Install PHP first.');
    return false;
  }

  const spinner = ora('Installing Composer...').start();
  try {
    const commands = [
      'php -r "copy(\'https://getcomposer.org/installer\', \'composer-setup.php\');"',
      'php composer-setup.php',
      'php -r "unlink(\'composer-setup.php\');"',
      'sudo mv composer.phar /usr/local/bin/composer',
    ];

    for (const cmd of commands) {
      execSync(cmd, { stdio: 'pipe', timeout: 60000 });
    }

    spinner.succeed('Composer installed globally');
    return true;
  } catch {
    spinner.fail('Failed to install Composer');
    ui.info('Manual install: https://getcomposer.org/download/');
    return false;
  }
}

/**
 * Install Claude Code if not present (cross-platform).
 */
export function installClaudeCode(): boolean {
  if (commandExists('claude')) {
    const version = getVersion('claude', '--version', '(\\d+\\.\\d+\\.\\d+)');
    ui.success(`Claude Code ${version || 'installed'}`);
    return true;
  }

  ui.warn('Claude Code not found. Installing...');
  const spinner = ora('Installing Claude Code...').start();
  try {
    execSync('npm install -g @anthropic-ai/claude-code', {
      stdio: 'pipe',
      timeout: 120000,
    });
    spinner.succeed('Claude Code installed');
    return true;
  } catch {
    spinner.fail('Failed to install Claude Code');
    ui.info('Manual install: npm install -g @anthropic-ai/claude-code');
    return false;
  }
}
