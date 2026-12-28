#!/usr/bin/env node
// @sv-version: 1.2.1
/**
 * rust-dev.mjs — unified cross-platform dev/test/lint/security/xtask runner for Rust Native projects.
 * Supports root Cargo.toml workspaces, single crates, and default Tauri v2 (`src-tauri/Cargo.toml`) layouts.
 *
 * Subcommands:
 *   doctor       Preflight check (rustc, cargo, cc/clang/cl, rustfmt, clippy, cargo-audit, cargo-deny, nextest, machete, llvm-cov, tauri)
 *   check        cargo check [--workspace] --all-targets
 *   build        cargo build [--workspace]
 *   fmt          cargo fmt --all
 *   fmt-check    cargo fmt --all -- --check
 *   lint         cargo clippy [--workspace] --all-targets -- -D warnings
 *   test         cargo nextest run + cargo test --doc (or cargo test)
 *   doc          cargo doc [--workspace] --no-deps
 *   machete      cargo machete (unused dependency check when installed)
 *   coverage     cargo llvm-cov [--workspace] (when installed)
 *   xtask [args] cargo run -p xtask -- [args] (defaults to check-deps)
 *   audit        cargo audit + cargo deny check (strict under --strict or CI=true)
 *   gate         Full local CI gate: check-rust-security -> fmt-check -> lint -> test+doctests -> xtask check-deps -> audit
 *   run [args]   cargo run [args]
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(process.cwd());
const [, , rawCmd = 'doctor', ...extraArgs] = process.argv;
const cmd = rawCmd.toLowerCase();

function resolveCargoDir() {
  if (existsSync(join(ROOT, 'Cargo.toml'))) return ROOT;
  if (existsSync(join(ROOT, 'src-tauri', 'Cargo.toml'))) return join(ROOT, 'src-tauri');
  return null;
}

const CARGO_DIR = resolveCargoDir();

function hasBin(bin, args = ['--version']) {
  const r = spawnSync(bin, args, { stdio: 'pipe', encoding: 'utf8', shell: false });
  if (r.error) return null;
  const line = (r.stdout || r.stderr || '').trim().split('\n')[0] || '';
  return r.status === 0 || (bin === 'cl' && /microsoft/i.test(line)) ? line || bin : null;
}

function hasCargoSubcommand(sub) {
  const r = spawnSync('cargo', [sub, '--version'], { stdio: 'pipe', encoding: 'utf8', shell: false });
  return r.status === 0 ? (r.stdout || r.stderr || '').trim().split('\n')[0] : null;
}

function run(bin, args, opts = {}) {
  const r = spawnSync(bin, args, {
    cwd: CARGO_DIR || ROOT,
    stdio: 'inherit',
    shell: false,
    ...opts,
  });
  return r.status ?? 1;
}

function hasWorkspace() {
  if (!CARGO_DIR) return false;
  try {
    return /\[workspace\]/.test(readFileSync(join(CARGO_DIR, 'Cargo.toml'), 'utf8'));
  } catch {
    return false;
  }
}

function hasPackageFilter(args) {
  return args.some((a) => a === '-p' || a === '--package' || a.startsWith('--package='));
}

function workspaceFlag(args = []) {
  return hasWorkspace() && !hasPackageFilter(args) ? ['--workspace'] : [];
}

function hasXtask() {
  return Boolean(CARGO_DIR && existsSync(join(CARGO_DIR, 'xtask', 'Cargo.toml')));
}

function denyTomlPath() {
  if (existsSync(join(ROOT, 'deny.toml'))) return join(ROOT, 'deny.toml');
  if (CARGO_DIR && existsSync(join(CARGO_DIR, 'deny.toml'))) return join(CARGO_DIR, 'deny.toml');
  return null;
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
  const cCompiler =
    hasBin('cc', ['--version']) ||
    hasBin('clang', ['--version']) ||
    (process.platform === 'win32' ? hasBin('cl', []) : null);
  check(
    'C compiler (cc/clang/cl)',
    cCompiler,
    true,
    process.platform === 'win32'
      ? 'Install Visual Studio C++ Build Tools (MSVC cl.exe) or LLVM clang'
      : 'Required for rusqlite (bundled) & sqlite-vec: macOS `xcode-select --install`, Linux `apt install build-essential clang`',
  );
  check('rustfmt', hasCargoSubcommand('fmt'), true, 'rustup component add rustfmt');
  check('clippy', hasCargoSubcommand('clippy'), true, 'rustup component add clippy');
  check('cargo-deny', hasCargoSubcommand('deny'), false, 'cargo install cargo-deny --locked');
  check('cargo-audit', hasCargoSubcommand('audit'), false, 'cargo install cargo-audit --locked');
  check('cargo-nextest', hasCargoSubcommand('nextest'), false, 'cargo install cargo-nextest --locked');
  check('cargo-machete', hasCargoSubcommand('machete'), false, 'cargo install cargo-machete --locked');
  check('cargo-llvm-cov', hasCargoSubcommand('llvm-cov'), false, 'cargo install cargo-llvm-cov --locked');

  const checkRepo = (label, value, hint) => {
    if (value) console.log(`  [ok]   ${label}: ${value}`);
    else console.log(`  [warn] ${label}: missing — ${hint}`);
  };
  console.log('\n=== Repository Checks ===\n');
  checkRepo(
    'Cargo.toml',
    CARGO_DIR
      ? `${hasWorkspace() ? 'Cargo Workspace' : 'Single-crate package'} (${CARGO_DIR === ROOT ? 'root' : 'src-tauri'})`
      : null,
    'Run `cargo init` or scaffold workspace Cargo.toml',
  );
  checkRepo('clippy.toml', existsSync(join(CARGO_DIR || ROOT, 'clippy.toml')) ? 'present' : null, 'Add clippy.toml with allow-unwrap-in-tests when using unwrap_used = "deny"');
  checkRepo('deny.toml', denyTomlPath() ? 'present' : null, 'Add root deny.toml for cargo deny check');
  checkRepo('xtask', hasXtask() ? 'xtask/Cargo.toml present' : null, 'Optional workspace member for `xtask check-deps`');
  if (existsSync(join(ROOT, 'src-tauri', 'tauri.conf.json'))) {
    check('tauri-cli', hasCargoSubcommand('tauri'), false, 'cargo install tauri-cli --locked (detected src-tauri/)');
  }

  process.exit(missingRequired > 0 ? 1 : 0);
}

if (!CARGO_DIR) {
  console.error(`No Cargo.toml found in ${ROOT} (or src-tauri/). Initialize a Rust package or workspace first.`);
  process.exit(1);
}

if (cmd === 'check') {
  process.exit(run('cargo', ['check', ...workspaceFlag(extraArgs), '--all-targets', ...extraArgs]));
}

if (cmd === 'build') {
  process.exit(run('cargo', ['build', ...workspaceFlag(extraArgs), ...extraArgs]));
}

if (cmd === 'fmt' || cmd === 'format') {
  process.exit(run('cargo', ['fmt', '--all', ...extraArgs]));
}

if (cmd === 'fmt-check') {
  process.exit(run('cargo', ['fmt', '--all', '--', '--check', ...extraArgs]));
}

if (cmd === 'lint' || cmd === 'clippy') {
  const sep = extraArgs.indexOf('--');
  const cargoFlags = sep >= 0 ? extraArgs.slice(0, sep) : extraArgs;
  const clippyFlags = sep >= 0 ? extraArgs.slice(sep + 1) : [];
  process.exit(
    run('cargo', [
      'clippy',
      ...workspaceFlag(cargoFlags),
      '--all-targets',
      ...cargoFlags,
      '--',
      '-D',
      'warnings',
      ...clippyFlags,
    ]),
  );
}

if (cmd === 'test') {
  const ws = workspaceFlag(extraArgs);
  if (hasCargoSubcommand('nextest')) {
    const nextestExit = run('cargo', ['nextest', 'run', '--no-tests=pass', ...ws, ...extraArgs]);
    if (nextestExit !== 0) process.exit(nextestExit);
    // nextest skips doctests by design — run doctests too for CI parity (pass through -p/--package)
    const docFilter = [];
    for (let i = 0; i < extraArgs.length; i++) {
      const a = extraArgs[i];
      if (a === '-p' || a === '--package') {
        docFilter.push(a, extraArgs[i + 1] ?? '');
        i++;
      } else if (a.startsWith('--package=')) {
        docFilter.push(a);
      }
    }
    const docProbe = spawnSync('cargo', ['test', '--doc', ...ws, ...docFilter], {
      cwd: CARGO_DIR,
      encoding: 'utf8',
      stdio: 'pipe',
      shell: false,
    });
    if (docProbe.stdout) process.stdout.write(docProbe.stdout);
    if (docProbe.stderr) process.stderr.write(docProbe.stderr);
    // Bin-only crates have no library targets — treat that specific message as non-fatal
    if (docProbe.status !== 0 && /no library targets found/i.test(docProbe.stderr || '')) {
      process.exit(0);
    }
    process.exit(docProbe.status ?? 1);
  }
  process.exit(run('cargo', ['test', ...ws, ...extraArgs]));
}

if (cmd === 'doc') {
  process.exit(run('cargo', ['doc', ...workspaceFlag(extraArgs), '--no-deps', ...extraArgs]));
}

if (cmd === 'machete') {
  if (!hasCargoSubcommand('machete')) {
    console.error('cargo-machete not installed (install: `cargo install cargo-machete --locked`)');
    process.exit(1);
  }
  process.exit(run('cargo', ['machete', ...extraArgs]));
}

if (cmd === 'coverage') {
  if (!hasCargoSubcommand('llvm-cov')) {
    console.error('cargo-llvm-cov not installed (install: `cargo install cargo-llvm-cov --locked`)');
    process.exit(1);
  }
  process.exit(run('cargo', ['llvm-cov', ...workspaceFlag(extraArgs), ...extraArgs]));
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
  const skipped = [];
  const strict = extraArgs.includes('--strict') || process.env.CI === 'true';

  if (hasCargoSubcommand('audit')) {
    const s = run('cargo', ['audit']);
    if (s !== 0) status = s;
  } else {
    skipped.push('cargo-audit (`cargo install cargo-audit --locked`)');
    if (strict) status = 1;
  }

  const denyPath = denyTomlPath();
  if (denyPath) {
    if (hasCargoSubcommand('deny')) {
      const s = run('cargo', ['deny', 'check']);
      if (s !== 0) status = s;
    } else {
      skipped.push('cargo-deny (`cargo install cargo-deny --locked`)');
      if (strict) status = 1;
    }
  } else {
    skipped.push('deny.toml missing at repository root');
    if (strict) status = 1;
  }

  if (skipped.length > 0) {
    console.warn(`\n[SKIPPED] Supply-chain checks not executed: ${skipped.join('; ')}${strict ? ' (FAILING in strict/CI mode)' : ' (pass --strict to fail)'}`);
  }
  process.exit(status);
}

if (cmd === 'gate') {
  const secScript = join(ROOT, 'scripts', 'check-rust-security.mjs');
  const strictArgs = extraArgs.includes('--strict') ? ['--strict'] : [];
  const steps = [];
  if (existsSync(secScript)) {
    steps.push(['Rust static security heuristic', 'node', [secScript, ROOT, ...strictArgs], ROOT]);
  } else {
    console.warn('[warn] scripts/check-rust-security.mjs not found — skipping static security heuristic');
  }
  steps.push(
    ['cargo fmt --check', 'cargo', ['fmt', '--all', '--', '--check'], CARGO_DIR],
    ['cargo clippy -D warnings', 'cargo', ['clippy', ...workspaceFlag(), '--all-targets', '--', '-D', 'warnings'], CARGO_DIR],
  );
  if (hasCargoSubcommand('nextest')) {
    steps.push(
      ['cargo nextest', 'cargo', ['nextest', 'run', '--no-tests=pass', ...workspaceFlag()], CARGO_DIR],
      ['cargo test --doc', 'node', [process.argv[1], 'test-doc'], ROOT],
    );
  } else {
    steps.push(['cargo test', 'cargo', ['test', ...workspaceFlag()], CARGO_DIR]);
  }
  if (hasXtask()) {
    steps.push(['xtask check-deps', 'cargo', ['run', '-p', 'xtask', '--', 'check-deps'], CARGO_DIR]);
  }
  for (const [label, bin, args, cwd] of steps) {
    console.log(`\n==> ${label}`);
    const s = run(bin, args, { cwd });
    if (s !== 0) process.exit(s);
  }
  console.log('\n==> cargo audit / cargo deny');
  const auditExit = run('node', [process.argv[1], 'audit', ...extraArgs], { cwd: ROOT });
  process.exit(auditExit);
}

if (cmd === 'test-doc') {
  const docProbe = spawnSync('cargo', ['test', '--doc', ...workspaceFlag(extraArgs), ...extraArgs], {
    cwd: CARGO_DIR,
    encoding: 'utf8',
    stdio: 'pipe',
    shell: false,
  });
  if (docProbe.stdout) process.stdout.write(docProbe.stdout);
  if (docProbe.stderr) process.stderr.write(docProbe.stderr);
  if (docProbe.status !== 0 && /no library targets found/i.test(docProbe.stderr || '')) {
    process.exit(0);
  }
  process.exit(docProbe.status ?? 1);
}

if (cmd === 'run') {
  if (existsSync(join(ROOT, 'src-tauri', 'tauri.conf.json')) && CARGO_DIR !== ROOT) {
    console.log('[info] Detected Tauri v2 (src-tauri/) — for full desktop + Vite HMR, run `cargo tauri dev` or `npm run tauri dev`.');
  }
  process.exit(run('cargo', ['run', ...extraArgs]));
}

console.error(`Unknown subcommand "${rawCmd}". Use: doctor | check | build | fmt | fmt-check | lint | test | doc | machete | coverage | xtask | audit | gate | run`);
process.exit(2);
