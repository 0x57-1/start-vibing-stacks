/**
 * Cross-OS Environment & Platform Detection (macOS / Linux / WSL / Windows).
 *
 * Centralizes OS checks, package-manager discovery, binary lookup, and
 * cross-platform path normalization so setup, installer, MCP, and session
 * pickers behave cleanly on Darwin, Linux, WSL, and Windows.
 */

import { spawnSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { homedir, platform } from 'os';

export type OsFamily = 'macos' | 'linux' | 'windows' | 'other';
export type PackageManager =
  | 'brew'
  | 'apt'
  | 'dnf'
  | 'pacman'
  | 'apk'
  | 'winget'
  | 'choco'
  | 'scoop'
  | 'none';

export interface PlatformInfo {
  raw: NodeJS.Platform;
  os: OsFamily;
  isMac: boolean;
  isLinux: boolean;
  isWindows: boolean;
  isWSL: boolean;
  packageManager: PackageManager;
  label: string;
}

/** Check if an executable exists on PATH (cross-platform: `where.exe` on Windows, `which` on POSIX). */
export function commandExists(bin: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!bin) return false;
  try {
    const isWin = platform() === 'win32';
    const res = spawnSync(isWin ? 'where.exe' : 'which', [bin], {
      stdio: 'ignore',
      timeout: 3000,
      env,
      windowsHide: true,
    });
    return res.status === 0;
  } catch {
    return false;
  }
}

/** True when running inside Windows Subsystem for Linux (WSL 1/2). */
export function detectWSL(rawPlatform: NodeJS.Platform = platform()): boolean {
  if (rawPlatform !== 'linux') return false;
  if (process.env['WSL_DISTRO_NAME'] || process.env['WSL_INTEROP']) return true;
  try {
    if (existsSync('/proc/version')) {
      return /microsoft|wsl/i.test(readFileSync('/proc/version', 'utf8'));
    }
  } catch {
    /* ignore */
  }
  return false;
}

/** Detect the best available system package manager for the current OS. */
export function detectPackageManager(os: OsFamily): PackageManager {
  if (os === 'macos') {
    return commandExists('brew') ? 'brew' : 'none';
  }
  if (os === 'windows') {
    if (commandExists('winget')) return 'winget';
    if (commandExists('choco')) return 'choco';
    if (commandExists('scoop')) return 'scoop';
    return 'none';
  }
  if (os === 'linux') {
    if (commandExists('apt-get')) return 'apt';
    if (commandExists('dnf')) return 'dnf';
    if (commandExists('pacman')) return 'pacman';
    if (commandExists('apk')) return 'apk';
    if (commandExists('brew')) return 'brew';
    return 'none';
  }
  return 'none';
}

/** Detect OS family, WSL state, and available package manager. */
export function detectPlatform(rawPlatform: NodeJS.Platform = platform()): PlatformInfo {
  const os: OsFamily =
    rawPlatform === 'darwin'
      ? 'macos'
      : rawPlatform === 'win32'
        ? 'windows'
        : rawPlatform === 'linux'
          ? 'linux'
          : 'other';
  const isWSL = detectWSL(rawPlatform);
  const packageManager = detectPackageManager(os);
  const label =
    os === 'macos'
      ? 'macOS'
      : os === 'windows'
        ? 'Windows'
        : isWSL
          ? 'Linux (WSL)'
          : os === 'linux'
            ? 'Linux'
            : rawPlatform;

  return {
    raw: rawPlatform,
    os,
    isMac: os === 'macos',
    isLinux: os === 'linux',
    isWindows: os === 'windows',
    isWSL,
    packageManager,
    label,
  };
}

/**
 * Convert an absolute project path into the slug Claude Code uses under
 * `~/.claude/projects/<slug>/` on both POSIX (`/Users/dev/app` → `-Users-dev-app`)
 * and Windows (`C:\Users\dev\app` → `C--Users-dev-app`).
 */
export function claudeProjectSlug(projectDir: string): string {
  return projectDir.replace(/[\\/:]/g, '-');
}

export function userHomeDir(): string {
  return homedir();
}

/**
 * Resolve a sensible default install command for common runtimes on Windows
 * when a stack.json only specifies macOS/Linux commands.
 */
export function resolveWindowsInstallCommand(
  commandName: string,
  pm: PackageManager,
  explicit?: string
): string | null {
  if (explicit) return explicit;
  const key = commandName.toLowerCase();

  if (pm === 'winget') {
    const wingetMap: Record<string, string> = {
      node: 'winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements',
      python3: 'winget install --id Python.Python.3.13 -e --accept-source-agreements --accept-package-agreements',
      python: 'winget install --id Python.Python.3.13 -e --accept-source-agreements --accept-package-agreements',
      php: 'winget install --id PHP.PHP.8.4 -e --accept-source-agreements --accept-package-agreements',
      git: 'winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements',
      uv: 'winget install --id astral-sh.uv -e --accept-source-agreements --accept-package-agreements',
    };
    return wingetMap[key] ?? null;
  }

  if (pm === 'choco') {
    const chocoMap: Record<string, string> = {
      node: 'choco install nodejs-lts -y',
      python3: 'choco install python3 -y',
      python: 'choco install python3 -y',
      php: 'choco install php -y',
      composer: 'choco install composer -y',
      git: 'choco install git -y',
    };
    return chocoMap[key] ?? null;
  }

  if (pm === 'scoop') {
    const scoopMap: Record<string, string> = {
      node: 'scoop install nodejs-lts',
      python3: 'scoop install python',
      python: 'scoop install python',
      php: 'scoop install php',
      composer: 'scoop install composer',
      git: 'scoop install git',
    };
    return scoopMap[key] ?? null;
  }

  return null;
}

/**
 * Adapt Debian/apt Linux commands in stack.json for dnf / pacman / apk distros
 * when running on non-Debian Linux environments.
 */
export function adaptLinuxInstallCommand(cmd: string, pm: PackageManager): string {
  if (!cmd || pm === 'apt' || pm === 'none') return cmd;
  if (!/\bapt(?:-get)?\s+install\b/i.test(cmd)) return cmd;

  const pkgMatch = cmd.match(/apt(?:-get)?\s+install\s+(?:-y\s+)?([^\s&;|]+)/i);
  const pkg = pkgMatch?.[1];
  if (!pkg) return cmd;

  if (pm === 'dnf') return `sudo dnf install -y ${pkg}`;
  if (pm === 'pacman') return `sudo pacman -S --noconfirm ${pkg}`;
  if (pm === 'apk') return `sudo apk add --no-cache ${pkg}`;
  return cmd;
}
