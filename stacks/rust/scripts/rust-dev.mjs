#!/usr/bin/env node
// @sv-version: 1.1.0
/**
 * rust-dev.mjs — unified cross-platform dev/test/lint/security/xtask runner for Rust Native projects.
 *
 * Subcommands:
 *   doctor       Preflight check (rustc, cargo, cc/clang, rustfmt, clippy, cargo-audit, cargo-deny, nextest, deny.toml, xtask, tauri)
 *   check        cargo check --workspace --all-targets
 *   build        cargo build --workspace
 *   fmt          cargo fmt --all
 *   fmt-check    cargo fmt --all -- --check
 *   lint         cargo clippy --workspace --all-targets -- -D warnings
 *   test         cargo nextest run --workspace (when installed) or cargo test --workspace
 *   doc          cargo doc --workspace --no-deps
 *   coverage     cargo llvm-cov --workspace (when installed)
 *   xtask [args] cargo run -p xtask -- [args] (defaults to check-deps)
 *   audit        cargo audit + cargo deny check (when installed)
 *   gate         Full local CI gate: check-rust-security -> fmt-check -> lint -> test -> xtask check-deps -> audit
 *   run [args]   cargo run [args]
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(process.cwd());
const [, , rawCmd = 'doctor', ...extraArgs] = process.argv;
const cmd = rawCmd.toLowerCase();

function hasBin(bin, args = ['--version']) {
  const r = spawnSync(bin, args, { stdio: 'pipe', encoding: 'utf8', shell: false });
  return r.status === 0 ? (r.stdout || r.stderr || '').trim().split('\n')[0] : null;
}

function hasCargoSubcommand(sub) {
  const r = spawnSync('cargo', [sub, '--version'], { stdio: 'pipe', encoding: 'utf8', shell: false });
  return r.status === 0 ? (r.stdout || r.stderr || '').trim().split('\n')[0] : null;
}

function run(bin, args, opts = {}) {
  const r = spawnSync(bin, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: false,
    ...opts,
  });
  return r.status ?? 1;
}

function hasWorkspace() {
  const cargoToml = join(ROOT, 'Cargo.toml');
  if (!existsSync(cargoToml)) return false;
  try {
    return /\[workspace\]/.test(readFileSync(cargoToml, 'utf8'));
  } catch {
    return false;
  }
}

function hasXtask() {
  return existsSync(join(ROOT, 'xtask', 'Cargo.toml'));
}

function workspaceFlag() {
  return hasWorkspace() ? ['--workspace'] : [];
}

if (cmd === 'doctor') {
  console.log('=== Rust Native Environment Doctor ===\n');
  let missingRequired = 0;

  const check = (label, value, required, hint) => {
    if (value) {
      console.log(`  [ok]   ${label}: ${value}`);
    } else if (required) {
      missingRequired++;
      console.log(`  [FAIL] ${label}: missing — ${hint}`);
    } else {
      console.log(`  [warn] ${label}: not installed — ${hint}`);
    }
  };

  check('rustc', hasBin('rustc'), true, 'Install via https://rustup.rs (rustup toolchain install stable)');
  check('cargo', hasBin('cargo'), true, 'Installed alongside rustup');
  check(
    'C compiler (cc/clang)',
    hasBin('cc', ['--version']) || hasBin('clang', ['--version']),
    true,
    'Required for rusqlite (bundled) & sqlite-vec: macOS `xcode-select --install`, Linux `apt install build-essential clang`',
  );
  check('rustfmt', hasCargoSubcommand('fmt'), true, 'rustup component add rustfmt');
  check('clippy', hasCargoSubcommand('clippy'), true, 'rustup component add clippy');
  check('cargo-audit', hasCargoSubcommand('audit'), false, 'cargo install cargo-audit --locked');
  check('cargo-deny', hasCargoSubcommand('deny'), false, 'cargo install cargo-deny --locked');
  check('cargo-nextest', hasCargoSubcommand('nextest'), false, 'cargo install cargo-nextest --locked');

  console.log('\n=== Repository Checks ===\n');
  const cargoTomlExists = existsSync(join(ROOT, 'Cargo.toml'));
  check('Cargo.toml', cargoTomlExists ? (hasWorkspace() ? 'Cargo Workspace detected' : 'Single-crate package') : null, false, 'Run `cargo init` or scaffold workspace Cargo.toml');
  check('deny.toml', existsSync(join(ROOT, 'deny.toml')) ? 'present' : null, false, 'Add root deny.toml for cargo deny check');
  check('xtask', hasXtask() ? 'xtask/Cargo.toml present' : null, false, 'Optional workspace member for `xtask check-deps`');
  if (existsSync(join(ROOT, 'src-tauri', 'tauri.conf.json'))) {
    check('tauri-cli', hasCargoSubcommand('tauri'), false, 'cargo install tauri-cli --locked (detected src-tauri/)');
  }

  process.exit(missingRequired > 0 ? 1 : 0);
}

if (!existsSync(join(ROOT, 'Cargo.toml'))) {
  console.error(`No Cargo.toml found in ${ROOT}. Initialize a Rust package or workspace first.`);
  process.exit(1);
}

if (cmd === 'check') {
  process.exit(run('cargo', ['check', ...workspaceFlag(), '--all-targets', ...extraArgs]));
}

if (cmd === 'build') {
  process.exit(run('cargo', ['build', ...workspaceFlag(), ...extraArgs]));
}

if (cmd === 'fmt' || cmd === 'format') {
  process.exit(run('cargo', ['fmt', '--all', ...extraArgs]));
}

if (cmd === 'fmt-check') {
  process.exit(run('cargo', ['fmt', '--all', '--', '--check', ...extraArgs]));
}

if (cmd === 'lint' || cmd === 'clippy') {
  process.exit(
    run('cargo', ['clippy', ...workspaceFlag(), '--all-targets', ...extraArgs, '--', '-D', 'warnings']),
  );
}

if (cmd === 'test') {
  if (hasCargoSubcommand('nextest')) {
    process.exit(run('cargo', ['nextest', 'run', ...workspaceFlag(), ...extraArgs]));
  }
  process.exit(run('cargo', ['test', ...workspaceFlag(), ...extraArgs]));
}

if (cmd === 'xtask') {
  if (!hasXtask()) {
    console.log('No xtask/Cargo.toml found — skipping xtask.');
    process.exit(0);
  }
  const taskArgs = extraArgs.length > 0 ? extraArgs : ['check-deps'];
  process.exit(run('cargo', ['run', '-p', 'xtask', '--', ...taskArgs]));
}

if (cmd === 'audit' || cmd === 'deny') {
  let status = 0;
  const strict = extraArgs.includes('--strict') || process.env.CI === 'true';

  if (hasCargoSubcommand('audit')) {
    const s = run('cargo', ['audit']);
    if (s !== 0) status = s;
  } else {
    console.warn('[warn] cargo-audit not installed (install: `cargo install cargo-audit --locked`)');
    if (strict) status = 1;
  }

  if (existsSync(join(ROOT, 'deny.toml'))) {
    if (hasCargoSubcommand('deny')) {
      const s = run('cargo', ['deny', 'check']);
      if (s !== 0) status = s;
    } else {
      console.warn('[warn] cargo-deny not installed (install: `cargo install cargo-deny --locked`)');
      if (strict) status = 1;
    }
  } else {
    console.warn('[warn] deny.toml missing at repository root — add deny.toml to enable `cargo deny check`');
  }
  process.exit(status);
}

if (cmd === 'gate') {
  const steps = [
    ['Rust security check', 'node', [join(ROOT, 'scripts', 'check-rust-security.mjs')]],
    ['cargo fmt --check', 'cargo', ['fmt', '--all', '--', '--check']],
    ['cargo clippy -D warnings', 'cargo', ['clippy', ...workspaceFlag(), '--all-targets', '--', '-D', 'warnings']],
    [
      'cargo test',
      'cargo',
      hasCargoSubcommand('nextest')
        ? ['nextest', 'run', ...workspaceFlag()]
        : ['test', ...workspaceFlag()],
    ],
  ];
  if (hasXtask()) {
    steps.push(['xtask check-deps', 'cargo', ['run', '-p', 'xtask', '--', 'check-deps']]);
  }
  for (const [label, bin, args] of steps) {
    if (bin === 'node' && !existsSync(args[0])) continue;
    console.log(`\n==> ${label}`);
    const s = run(bin, args);
    if (s !== 0) process.exit(s);
  }
  console.log('\n==> cargo audit / cargo deny');
  const auditExit = run('node', [process.argv[1], 'audit', ...extraArgs]);
  process.exit(auditExit);
}

if (cmd === 'run') {
  process.exit(run('cargo', ['run', ...extraArgs]));
}

if (cmd === 'doc') {
  process.exit(run('cargo', ['doc', ...workspaceFlag(), '--no-deps', ...extraArgs]));
}

if (cmd === 'coverage') {
  if (!hasCargoSubcommand('llvm-cov')) {
    console.error('cargo-llvm-cov not installed (install: `cargo install cargo-llvm-cov --locked`)');
    process.exit(1);
  }
  process.exit(run('cargo', ['llvm-cov', ...workspaceFlag(), ...extraArgs]));
}

console.error(`Unknown subcommand "${rawCmd}". Use: doctor | check | build | fmt | fmt-check | lint | test | doc | coverage | xtask | audit | gate | run`);
process.exit(2);
