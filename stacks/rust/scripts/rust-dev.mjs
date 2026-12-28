#!/usr/bin/env node
// @sv-version: 2.0.0
/**
 * rust-dev.mjs — unified cross-platform dev/init/verify/test/lint/security/xtask runner for Rust Native projects.
 * Supports root Cargo.toml workspaces, single crates, member subdirectories, and Tauri v2 (`src-tauri/Cargo.toml`).
 *
 * Subcommands:
 *   doctor             Preflight check (rustc, cargo, cc/clang/cl, rustfmt, clippy, audit, deny, nextest, machete, llvm-cov, tauri)
 *   init [--scaffold]  Idempotently create missing baseline config files (clippy.toml, rustfmt.toml, deny.toml, .cargo/config.toml, rust-toolchain.toml);
 *                      scaffolds a minimal compilable workspace when no Cargo.toml exists (never overwrites existing files)
 *   check-workspace    Fast structural gate: [lints] workspace = true on all members, #![forbid(unsafe_code)] + zero std IO on *-proto/*-types
 *   verify [-p crate]  Deterministic agent edit loop: check-workspace -> fmt -> check (short + borrow detail) -> clippy -D warnings -> test
 *   fix -p <crate>     Multi-instance-safe auto-fix: cargo clippy --fix --allow-dirty --allow-staged -p <crate> && cargo fmt -p <crate>
 *   check              cargo check [--workspace] --all-targets
 *   build              cargo build [--workspace]
 *   fmt                cargo fmt --all
 *   fmt-check          cargo fmt --all -- --check
 *   lint               cargo clippy [--workspace] --all-targets -- -D warnings
 *   test               cargo nextest run + cargo test --doc (or cargo test)
 *   doc                cargo doc [--workspace] --no-deps
 *   machete            cargo machete (unused dependency check when installed)
 *   coverage           cargo llvm-cov [--workspace] (when installed)
 *   xtask [args]       cargo run -p xtask -- [args] (defaults to check-deps)
 *   audit [--strict]   cargo audit + cargo deny check (strict under --strict or CI=true)
 *   gate [--strict]    Full local CI gate: check-workspace -> check-rust-security -> fmt-check -> lint -> test -> xtask -> audit
 *   run [args]         Run binary (or `cargo tauri dev` / `npm run tauri dev` when src-tauri/tauri.conf.json exists)
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const CWD = resolve(process.cwd());
const [, , rawCmd = 'doctor', ...extraArgs] = process.argv;
const cmd = rawCmd.toLowerCase();

function walkUpFind(startDir, predicate) {
  let cur = resolve(startDir);
  while (true) {
    const hit = predicate(cur);
    if (hit) return hit;
    const parent = dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

function resolveCargoDir() {
  // 1. Ask cargo for the authoritative workspace root from any member/subdir
  const loc = spawnSync('cargo', ['locate-project', '--workspace', '--message-format', 'plain'], {
    cwd: CWD,
    stdio: 'pipe',
    encoding: 'utf8',
    shell: false,
  });
  if (loc.status === 0 && loc.stdout.trim()) {
    const dir = dirname(resolve(loc.stdout.trim()));
    // If a stray root Cargo.toml is not a workspace including src-tauri, prefer src-tauri
    const tauriDir = join(dir, 'src-tauri');
    if (existsSync(join(tauriDir, 'tauri.conf.json')) && existsSync(join(tauriDir, 'Cargo.toml'))) {
      try {
        const rootText = readFileSync(join(dir, 'Cargo.toml'), 'utf8');
        if (!/\[workspace\]/.test(rootText) || !rootText.includes('src-tauri')) {
          return tauriDir;
        }
      } catch {
        /* fall through */
      }
    }
    return dir;
  }
  // 2. Fallback: walk up for Cargo.toml or src-tauri/Cargo.toml (works even without cargo installed)
  return walkUpFind(CWD, (dir) => {
    if (existsSync(join(dir, 'src-tauri', 'tauri.conf.json')) && existsSync(join(dir, 'src-tauri', 'Cargo.toml'))) {
      if (existsSync(join(dir, 'Cargo.toml'))) {
        try {
          const t = readFileSync(join(dir, 'Cargo.toml'), 'utf8');
          if (/\[workspace\]/.test(t) && t.includes('src-tauri')) return dir;
        } catch {
          /* ignore */
        }
      }
      return join(dir, 'src-tauri');
    }
    if (existsSync(join(dir, 'Cargo.toml'))) return dir;
    if (existsSync(join(dir, 'src-tauri', 'Cargo.toml'))) return join(dir, 'src-tauri');
    return null;
  });
}

function resolveRepoRoot(cargoDir) {
  const fromScripts = walkUpFind(CWD, (dir) =>
    existsSync(join(dir, 'scripts', 'check-rust-security.mjs')) ? dir : null,
  );
  if (fromScripts) return fromScripts;
  if (cargoDir) {
    const parent = dirname(cargoDir);
    if (basename(cargoDir) === 'src-tauri' && existsSync(join(parent, 'scripts', 'check-rust-security.mjs'))) {
      return parent;
    }
    if (existsSync(join(cargoDir, 'scripts', 'check-rust-security.mjs'))) return cargoDir;
    if (basename(cargoDir) === 'src-tauri') return parent;
    return cargoDir;
  }
  return CWD;
}

const CARGO_DIR = resolveCargoDir();
const REPO_ROOT = resolveRepoRoot(CARGO_DIR);

function hasBin(bin, args = ['--version']) {
  const r = spawnSync(bin, args, { stdio: 'pipe', encoding: 'utf8', shell: false });
  if (r.error) return null;
  const line = (r.stdout || r.stderr || '').trim().split('\n')[0] || '';
  return r.status === 0 || (bin === 'cl' && /microsoft/i.test(line)) ? line || bin : null;
}

function findWindowsMsvc() {
  if (process.platform !== 'win32') return null;
  const direct = hasBin('cl', []);
  if (direct) return direct;
  if (process.env.VCINSTALLDIR && existsSync(process.env.VCINSTALLDIR)) {
    return `MSVC (${process.env.VCINSTALLDIR})`;
  }
  const vswhere = join(
    process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
    'Microsoft Visual Studio',
    'Installer',
    'vswhere.exe',
  );
  if (existsSync(vswhere)) {
    const r = spawnSync(
      vswhere,
      ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'],
      { stdio: 'pipe', encoding: 'utf8', shell: false },
    );
    const installPath = (r.stdout || '').trim();
    if (r.status === 0 && installPath) return `MSVC Build Tools (${installPath})`;
  }
  return null;
}

function hasCargoSubcommand(sub) {
  const r = spawnSync('cargo', [sub, '--version'], { stdio: 'pipe', encoding: 'utf8', shell: false });
  return r.status === 0 ? (r.stdout || r.stderr || '').trim().split('\n')[0] : null;
}

function run(bin, args, opts = {}) {
  const r = spawnSync(bin, args, {
    cwd: CARGO_DIR || REPO_ROOT,
    stdio: 'inherit',
    shell: false,
    ...opts,
  });
  return r.status ?? 1;
}

function hasWorkspace(dir = CARGO_DIR) {
  if (!dir) return false;
  try {
    return /\[workspace\]/.test(readFileSync(join(dir, 'Cargo.toml'), 'utf8'));
  } catch {
    return false;
  }
}

function hasPackageFilter(args) {
  return args.some((a) => a === '-p' || a === '--package' || a.startsWith('--package='));
}

function extractPackageFilter(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-p' || a === '--package') {
      if (args[i + 1]) out.push(a, args[i + 1]);
      i++;
    } else if (a.startsWith('--package=')) {
      out.push(a);
    }
  }
  return out;
}

function workspaceFlag(args = []) {
  return hasWorkspace() && !hasPackageFilter(args) ? ['--workspace'] : [];
}

function hasXtask() {
  return Boolean(CARGO_DIR && existsSync(join(CARGO_DIR, 'xtask', 'Cargo.toml')));
}

function denyTomlPath() {
  if (existsSync(join(REPO_ROOT, 'deny.toml'))) return join(REPO_ROOT, 'deny.toml');
  if (CARGO_DIR && existsSync(join(CARGO_DIR, 'deny.toml'))) return join(CARGO_DIR, 'deny.toml');
  return null;
}

function stripRustComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

function walkRsFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) walkRsFiles(full, out);
    else if (ent.isFile() && ent.name.endsWith('.rs')) out.push(full);
  }
  return out;
}

// --- Baseline templates for `init` (aligned with rust-workspace & rust-security skills) ---
const CLIPPY_TOML = `allow-unwrap-in-tests = true
allow-expect-in-tests = true
await-holding-invalid-types = [
  "dashmap::mapref::one::Ref",
  "dashmap::mapref::one::RefMut",
  "dashmap::mapref::multiple::RefMulti",
  "dashmap::mapref::multiple::RefMutMulti",
  "dashmap::mapref::entry::Entry",
]
`;

const RUSTFMT_TOML = `style_edition = "2024"
`;

const CARGO_CONFIG_TOML = `[alias]
xtask = "run --package xtask --"
`;

const DENY_TOML = `[graph]
all-features = false

[advisories]
version = 2
yanked = "deny"
ignore = []

[licenses]
version = 2
allow = [
  "MIT",
  "Apache-2.0",
  "Apache-2.0 WITH LLVM-exception",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "Unicode-3.0",
  "Zlib",
  "MPL-2.0",
  "CDLA-Permissive-2.0", # required by webpki-roots
  "CC0-1.0",             # required by rhai (tiny-keccak)
]

[bans]
multiple-versions = "warn"
wildcards = "deny"
allow-wildcard-paths = true # allows internal workspace path deps (with publish = false)
deny = [
  { crate = "openssl-sys", reason = "Prefer rustls + aws-lc-rs" },
  # If using sqlx-postgres, add \`wrappers = ["sqlx-postgres"]\` to the md-5 entry
  { crate = "md-5", reason = "Weak hash — use blake3 or sha2" },
  { crate = "sha-1", reason = "Weak hash — use blake3 or sha2" },
]

[sources]
unknown-registry = "deny"
unknown-git = "deny"
allow-registry = ["https://github.com/rust-lang/crates.io-index"]
`;

function detectToolchainChannel() {
  const ver = hasBin('rustc');
  const m = ver && ver.match(/rustc\s+(\d+\.\d+)\.\d+/);
  return m ? m[1] : 'stable';
}

function writeFileExclusive(fullPath, content) {
  mkdirSync(dirname(fullPath), { recursive: true });
  try {
    writeFileSync(fullPath, content, { flag: 'wx' });
    return 'created';
  } catch (err) {
    if (err && err.code === 'EEXIST') return 'kept';
    throw err;
  }
}

function sanitizeCrateSlug(raw) {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!cleaned || /^\d/.test(cleaned)) return 'app';
  return cleaned;
}

function runInit() {
  const targetDir = CARGO_DIR || CWD;
  const wantScaffold = extraArgs.includes('--scaffold') || !CARGO_DIR;
  const channel = detectToolchainChannel();

  console.log(`=== Rust Baseline Init (${targetDir}) ===\n`);
  const report = (rel, status) => console.log(`  [${status}] ${rel}`);

  report('clippy.toml', writeFileExclusive(join(targetDir, 'clippy.toml'), CLIPPY_TOML));
  report('rustfmt.toml', writeFileExclusive(join(targetDir, 'rustfmt.toml'), RUSTFMT_TOML));
  report('deny.toml', writeFileExclusive(join(targetDir, 'deny.toml'), DENY_TOML));
  report('.cargo/config.toml', writeFileExclusive(join(targetDir, '.cargo', 'config.toml'), CARGO_CONFIG_TOML));
  report(
    'rust-toolchain.toml',
    writeFileExclusive(
      join(targetDir, 'rust-toolchain.toml'),
      `[toolchain]\nchannel = "${channel}"\ncomponents = ["rustfmt", "clippy"]\n`,
    ),
  );

  const gitignorePath = join(targetDir, '.gitignore');
  if (!existsSync(gitignorePath)) {
    report('.gitignore', writeFileExclusive(gitignorePath, '/target\n'));
  } else {
    const gi = readFileSync(gitignorePath, 'utf8');
    if (!/(^|\n)\/?target\/?(\n|$)/.test(gi)) {
      console.log('  [hint] .gitignore exists without `/target` — add `/target` to ignore Cargo build artifacts');
    } else {
      report('.gitignore', 'kept');
    }
  }

  if (wantScaffold && !existsSync(join(targetDir, 'Cargo.toml'))) {
    const slug = sanitizeCrateSlug(basename(targetDir));
    const protoCrate = `${slug}-proto`;
    const protoIdent = protoCrate.replace(/-/g, '_');

    const rootCargo = `[workspace]
resolver = "3"
members = ["crates/*", "apps/*", "xtask"]

[workspace.package]
edition = "2024"
rust-version = "1.89"
license = "MIT OR Apache-2.0"

[workspace.lints.rust]
unsafe_code = "warn"

[workspace.lints.clippy]
unwrap_used = "deny"
expect_used = "deny"
await_holding_lock = "deny"
undocumented_unsafe_blocks = "deny"
large_futures = "warn"
dbg_macro = "warn"
todo = "warn"

[workspace.dependencies]
anyhow = "1"
serde = { version = "1", features = ["derive"] }
thiserror = "2"
uuid = { version = "1", features = ["v7", "serde"] }
${protoCrate} = { path = "crates/${protoCrate}" }
`;

    const protoToml = `[package]
name = "${protoCrate}"
version = "0.1.0"
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish = false

[lints]
workspace = true

[dependencies]
serde.workspace = true
thiserror.workspace = true
uuid.workspace = true
`;

    const protoLib = `#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct RequestId(Uuid);

impl RequestId {
    #[must_use]
    pub fn new() -> Self {
        Self(Uuid::now_v7())
    }
}

impl Default for RequestId {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_ids_are_unique() {
        assert_ne!(RequestId::new(), RequestId::new());
    }
}
`;

    const appToml = `[package]
name = "${slug}"
version = "0.1.0"
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish = false

[lints]
workspace = true

[dependencies]
anyhow.workspace = true
${protoCrate}.workspace = true
`;

    const appMain = `fn main() -> anyhow::Result<()> {
    let _id = ${protoIdent}::RequestId::new();
    Ok(())
}
`;

    const xtaskToml = `[package]
name = "xtask"
version = "0.1.0"
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish = false

[lints]
workspace = true

[dependencies]
anyhow.workspace = true
cargo_metadata = "0.23"
`;

    const xtaskMain = `use anyhow::{Context, Result, bail};
use cargo_metadata::{DependencyKind, MetadataCommand, PackageId};
use std::collections::{HashMap, HashSet, VecDeque};
use std::process::Command;

const FORBIDDEN_IN_PROTO: &[&str] = &[
    "tokio", "rusqlite", "sqlx", "reqwest", "axum", "actix-web", "tonic",
];

fn check_deps() -> Result<()> {
    let host_out = Command::new("rustc").args(["--print", "host-tuple"]).output()?;
    let host = String::from_utf8(host_out.stdout)?.trim().to_owned();
    let meta = MetadataCommand::new()
        .other_options(vec!["--filter-platform".into(), host])
        .exec()?;
    let resolve = meta
        .resolve
        .as_ref()
        .context("missing resolved dependency graph")?;
    let pkg_names: HashMap<&PackageId, &str> =
        meta.packages.iter().map(|p| (&p.id, p.name.as_str())).collect();
    let edges: HashMap<&PackageId, Vec<&PackageId>> = resolve
        .nodes
        .iter()
        .map(|n| {
            let deps = n
                .deps
                .iter()
                .filter(|d| {
                    d.dep_kinds
                        .iter()
                        .any(|k| k.kind != DependencyKind::Development)
                })
                .map(|d| &d.pkg)
                .collect();
            (&n.id, deps)
        })
        .collect();

    for pkg in meta.workspace_packages() {
        if !(pkg.name.ends_with("-proto") || pkg.name.ends_with("-types")) {
            continue;
        }
        let mut seen = HashSet::new();
        let mut queue = VecDeque::from([&pkg.id]);
        while let Some(id) = queue.pop_front() {
            for dep in edges.get(id).into_iter().flatten() {
                if !seen.insert(*dep) {
                    continue;
                }
                if let Some(name) = pkg_names.get(dep)
                    && FORBIDDEN_IN_PROTO.contains(name)
                {
                    bail!(
                        "pure crate \`{}\` transitively depends on forbidden IO crate \`{name}\`",
                        pkg.name
                    );
                }
                queue.push_back(dep);
            }
        }
    }
    Ok(())
}

fn main() -> Result<()> {
    check_deps()
}
`;

    report('Cargo.toml', writeFileExclusive(join(targetDir, 'Cargo.toml'), rootCargo));
    report(`crates/${protoCrate}/Cargo.toml`, writeFileExclusive(join(targetDir, 'crates', protoCrate, 'Cargo.toml'), protoToml));
    report(`crates/${protoCrate}/src/lib.rs`, writeFileExclusive(join(targetDir, 'crates', protoCrate, 'src', 'lib.rs'), protoLib));
    report(`apps/${slug}/Cargo.toml`, writeFileExclusive(join(targetDir, 'apps', slug, 'Cargo.toml'), appToml));
    report(`apps/${slug}/src/main.rs`, writeFileExclusive(join(targetDir, 'apps', slug, 'src', 'main.rs'), appMain));
    report('xtask/Cargo.toml', writeFileExclusive(join(targetDir, 'xtask', 'Cargo.toml'), xtaskToml));
    report('xtask/src/main.rs', writeFileExclusive(join(targetDir, 'xtask', 'src', 'main.rs'), xtaskMain));
  }

  console.log('\nNext: run `node scripts/rust-dev.mjs gate` to verify the baseline.');
  return 0;
}

function runCheckWorkspace() {
  if (!CARGO_DIR) {
    console.error(`No Cargo.toml found from ${CWD}`);
    return 1;
  }
  const metaRun = spawnSync('cargo', ['metadata', '--no-deps', '--format-version', '1'], {
    cwd: CARGO_DIR,
    stdio: 'pipe',
    encoding: 'utf8',
    shell: false,
  });
  if (metaRun.status !== 0) {
    if (metaRun.stderr) process.stderr.write(metaRun.stderr);
    return metaRun.status ?? 1;
  }
  const meta = JSON.parse(metaRun.stdout);
  const wsRoot = resolve(meta.workspace_root || CARGO_DIR);
  const rootTomlPath = join(wsRoot, 'Cargo.toml');
  const rootToml = existsSync(rootTomlPath) ? readFileSync(rootTomlPath, 'utf8') : '';
  const rootHasWorkspaceLints = /\[workspace\.lints(?:\.|\])/.test(rootToml);

  const failures = [];
  const warnings = [];

  const memberIds = new Set(meta.workspace_members || []);
  const members = (meta.packages || []).filter((p) => memberIds.has(p.id));

  for (const pkg of members) {
    const manifestPath = resolve(pkg.manifest_path);
    const pkgDir = dirname(manifestPath);
    const relManifest = manifestPath.startsWith(wsRoot)
      ? manifestPath.slice(wsRoot.length + 1).replace(/\\/g, '/')
      : manifestPath;

    // 1. Enforce [lints] workspace = true on every workspace member when [workspace.lints] is defined
    if (rootHasWorkspaceLints && manifestPath !== rootTomlPath) {
      const mText = readFileSync(manifestPath, 'utf8');
      if (!/\[lints\]\s*\n(?:[^\[]*\n)*?\s*workspace\s*=\s*true\b/.test(mText)) {
        failures.push(`${relManifest}: missing \`[lints]\\nworkspace = true\` (workspace defines [workspace.lints])`);
      }
    }

    // 2. Enforce #![forbid(unsafe_code)] and zero std IO in *-proto / *-types crates
    if (pkg.name.endsWith('-proto') || pkg.name.endsWith('-types')) {
      const libRs = join(pkgDir, 'src', 'lib.rs');
      if (existsSync(libRs)) {
        const stripped = stripRustComments(readFileSync(libRs, 'utf8'));
        if (!/#!\[forbid\(\s*unsafe_code\s*\)\]/.test(stripped)) {
          failures.push(`${pkg.name} (${libRs}): missing active \`#![forbid(unsafe_code)]\``);
        }
      }
      for (const rsFile of walkRsFiles(join(pkgDir, 'src'))) {
        const stripped = stripRustComments(readFileSync(rsFile, 'utf8'));
        const ioMatch = stripped.match(/\bstd::(?:fs|net|process|env)\b/);
        if (ioMatch) {
          failures.push(`${pkg.name} (${rsFile}): pure crate must not use \`${ioMatch[0]}\``);
        }
      }
    }
  }

  for (const cfgFile of ['clippy.toml', 'rustfmt.toml']) {
    if (!existsSync(join(wsRoot, cfgFile))) {
      warnings.push(`missing ${cfgFile} — run \`node scripts/rust-dev.mjs init\``);
    }
  }
  if (!denyTomlPath()) {
    warnings.push('missing deny.toml — run `node scripts/rust-dev.mjs init`');
  }

  if (warnings.length > 0) {
    for (const w of warnings) console.warn(`  [warn] ${w}`);
  }
  if (failures.length > 0) {
    console.error('\ncheck-workspace: FAILED');
    for (const f of failures) console.error(`  [FAIL] ${f}`);
    return 1;
  }
  console.log(`check-workspace: OK (${members.length} crate${members.length === 1 ? '' : 's'} verified)`);
  return 0;
}

function runTest(args) {
  const ws = workspaceFlag(args);
  if (hasCargoSubcommand('nextest')) {
    const nextestExit = run('cargo', ['nextest', 'run', '--no-tests=pass', ...ws, ...args]);
    if (nextestExit !== 0) return nextestExit;
    return runTestDoc(extractPackageFilter(args));
  }
  return run('cargo', ['test', ...ws, ...args]);
}

function runTestDoc(args) {
  const docProbe = spawnSync('cargo', ['test', '--doc', ...workspaceFlag(args), ...args], {
    cwd: CARGO_DIR,
    encoding: 'utf8',
    stdio: 'pipe',
    shell: false,
  });
  if (docProbe.stdout) process.stdout.write(docProbe.stdout);
  if (docProbe.stderr) process.stderr.write(docProbe.stderr);
  if (docProbe.status !== 0 && /no library targets found/i.test(docProbe.stderr || '')) {
    return 0;
  }
  return docProbe.status ?? 1;
}

if (cmd === 'init') {
  process.exit(runInit());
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
    findWindowsMsvc();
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
      ? `${hasWorkspace() ? 'Cargo Workspace' : 'Single-crate package'} (${CARGO_DIR})`
      : null,
    'Run `node scripts/rust-dev.mjs init` to scaffold a clean Cargo workspace',
  );
  checkRepo('clippy.toml', CARGO_DIR && existsSync(join(CARGO_DIR, 'clippy.toml')) ? 'present' : null, 'Run `node scripts/rust-dev.mjs init`');
  checkRepo('rustfmt.toml', CARGO_DIR && existsSync(join(CARGO_DIR, 'rustfmt.toml')) ? 'present' : null, 'Run `node scripts/rust-dev.mjs init`');
  checkRepo('deny.toml', denyTomlPath() ? 'present' : null, 'Run `node scripts/rust-dev.mjs init`');
  checkRepo('xtask', hasXtask() ? 'xtask/Cargo.toml present' : null, 'Optional workspace member for `xtask check-deps`');
  if (existsSync(join(REPO_ROOT, 'src-tauri', 'tauri.conf.json')) || existsSync(join(REPO_ROOT, 'tauri.conf.json'))) {
    check('tauri-cli', hasCargoSubcommand('tauri'), false, 'cargo install tauri-cli --locked (detected Tauri v2)');
  }

  process.exit(missingRequired > 0 ? 1 : 0);
}

if (!CARGO_DIR) {
  console.error(`No Cargo.toml found from ${CWD} (or src-tauri/). Run \`node scripts/rust-dev.mjs init\` first.`);
  process.exit(1);
}

if (cmd === 'check-workspace') {
  process.exit(runCheckWorkspace());
}

if (cmd === 'verify') {
  const pkgFilter = extractPackageFilter(extraArgs);
  const ws = workspaceFlag(extraArgs);
  console.log('==> 1/5 check-workspace');
  let s = runCheckWorkspace();
  if (s !== 0) process.exit(s);

  console.log('\n==> 2/5 cargo fmt');
  s = run('cargo', ['fmt', ...(pkgFilter.length > 0 ? pkgFilter : ['--all'])]);
  if (s !== 0) process.exit(s);

  console.log('\n==> 3/5 cargo check (short diagnostics)');
  const chk = spawnSync(
    'cargo',
    ['check', ...ws, '--all-targets', '--message-format=short', ...extraArgs],
    { cwd: CARGO_DIR, encoding: 'utf8', stdio: 'pipe', shell: false },
  );
  if (chk.stdout) process.stdout.write(chk.stdout);
  if (chk.stderr) process.stderr.write(chk.stderr);
  if (chk.status !== 0) {
    const combined = `${chk.stdout || ''}\n${chk.stderr || ''}`;
    if (/\b(?:E0382|E0499|E0502|E0505|E0597|E0277)\b/.test(combined)) {
      console.error('\n==> Reprinting full ownership/Send diagnostic for first error:');
      const full = spawnSync('cargo', ['check', ...ws, '--all-targets', ...extraArgs], {
        cwd: CARGO_DIR,
        encoding: 'utf8',
        stdio: 'pipe',
        shell: false,
      });
      const detailLines = (full.stderr || '').split('\n').slice(0, 45).join('\n');
      if (detailLines) process.stderr.write(detailLines + '\n');
    }
    process.exit(chk.status ?? 1);
  }

  console.log('\n==> 4/5 cargo clippy -D warnings');
  s = run('cargo', ['clippy', ...ws, '--all-targets', ...extraArgs, '--', '-D', 'warnings']);
  if (s !== 0) process.exit(s);

  console.log('\n==> 5/5 tests');
  process.exit(runTest(extraArgs));
}

if (cmd === 'fix') {
  const pkgFilter = extractPackageFilter(extraArgs);
  if (pkgFilter.length === 0) {
    console.error('`fix` requires `-p <crate>` (or `--package <crate>`) so parallel agent sessions never rewrite sibling crates.');
    process.exit(2);
  }
  const s = run('cargo', ['clippy', '--fix', '--allow-dirty', '--allow-staged', '--all-targets', ...pkgFilter]);
  if (s !== 0) process.exit(s);
  process.exit(run('cargo', ['fmt', ...pkgFilter]));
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
  process.exit(runTest(extraArgs));
}

if (cmd === 'test-doc') {
  process.exit(runTestDoc(extraArgs));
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
  const secScript = join(REPO_ROOT, 'scripts', 'check-rust-security.mjs');
  const strictArgs = extraArgs.includes('--strict') ? ['--strict'] : [];

  console.log('\n==> check-workspace');
  const wsExit = runCheckWorkspace();
  if (wsExit !== 0) process.exit(wsExit);

  if (!existsSync(secScript)) {
    console.error(`[FAIL] Required security gate missing: ${secScript}`);
    process.exit(1);
  }

  const steps = [
    ['Rust static security heuristic', 'node', [secScript, REPO_ROOT, ...strictArgs], REPO_ROOT],
    ['cargo fmt --check', 'cargo', ['fmt', '--all', '--', '--check'], CARGO_DIR],
    ['cargo clippy -D warnings', 'cargo', ['clippy', ...workspaceFlag(), '--all-targets', '--', '-D', 'warnings'], CARGO_DIR],
  ];
  if (hasCargoSubcommand('nextest')) {
    steps.push(
      ['cargo nextest', 'cargo', ['nextest', 'run', '--no-tests=pass', ...workspaceFlag()], CARGO_DIR],
      ['cargo test --doc', 'node', [process.argv[1], 'test-doc'], CARGO_DIR],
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
  const auditExit = run('node', [process.argv[1], 'audit', ...extraArgs], { cwd: CARGO_DIR });
  process.exit(auditExit);
}

if (cmd === 'run') {
  const isTauri =
    existsSync(join(REPO_ROOT, 'src-tauri', 'tauri.conf.json')) ||
    existsSync(join(REPO_ROOT, 'tauri.conf.json'));
  if (isTauri) {
    if (hasCargoSubcommand('tauri')) {
      process.exit(run('cargo', ['tauri', 'dev', ...extraArgs], { cwd: REPO_ROOT }));
    }
    const pkgPath = join(REPO_ROOT, 'package.json');
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
        if (pkg?.scripts?.tauri) {
          const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
          process.exit(run(npmBin, ['run', 'tauri', 'dev', ...extraArgs], { cwd: REPO_ROOT }));
        }
      } catch {
        /* fall through */
      }
    }
    console.log('[info] Tauri v2 detected — install `cargo install tauri-cli --locked` or run `npm run tauri dev` for desktop + Vite HMR.');
  }
  process.exit(run('cargo', ['run', ...extraArgs]));
}

console.error(`Unknown subcommand "${rawCmd}". Use: doctor | init | check-workspace | verify | fix | check | build | fmt | fmt-check | lint | test | doc | machete | coverage | xtask | audit | gate | run`);
process.exit(2);
