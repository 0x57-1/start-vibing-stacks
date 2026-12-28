#!/usr/bin/env node
/**
 * Empirical Rust Skill & Gate Verifier (`scripts/check-rust-snippets.mjs`)
 *
 * Extracts verbatim Rust/TOML code blocks from `stacks/rust/skills/<skill>/SKILL.md`,
 * builds a real temporary Cargo workspace using `stacks/rust/scripts/rust-dev.mjs`,
 * and verifies:
 *   1. `rust-dev.mjs init --scaffold` + idempotency
 *   2. Verbatim `cargo fmt --all -- --check` across all 6 Rust skill snippets
 *   3. `cargo clippy --workspace --all-targets -- -D warnings`
 *   4. `cargo test --workspace` + doctests + `cargo run -p xtask -- check-deps`
 *   5. `rust-dev.mjs check-workspace`, `verify -p`, subdir root discovery
 *   6. Negative tests (missing `[lints]`, commented `forbid(unsafe_code)`, `std::fs` in `*-proto`,
 *      transitive `tokio` in `*-proto`, SecretString vs raw String CWE-532, broken sibling from subdir)
 *
 * Usage:
 *   node scripts/check-rust-snippets.mjs            # skips gracefully (exit 0) if cargo/rustc absent
 *   node scripts/check-rust-snippets.mjs --require  # fails (exit 1) if cargo/rustc absent
 */

import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');
const REQUIRE = process.argv.includes('--require');

function hasTool(cmd, args = ['--version']) {
  const res = spawnSync(cmd, args, { stdio: 'pipe', encoding: 'utf8' });
  return !res.error && res.status === 0;
}

if (!hasTool('cargo') || !hasTool('rustc')) {
  if (REQUIRE) {
    console.error('[check-rust-snippets] FAIL: cargo/rustc not found (--require set).');
    process.exit(1);
  }
  console.log('[check-rust-snippets] SKIPPED: cargo/rustc not installed in this environment.');
  process.exit(0);
}

function extractFirstBlock(skillName, lang = 'rust') {
  const mdPath = join(REPO_ROOT, 'stacks', 'rust', 'skills', skillName, 'SKILL.md');
  const content = readFileSync(mdPath, 'utf8');
  const re = new RegExp('```' + lang + '\\r?\\n([\\s\\S]*?)```', 'm');
  const match = content.match(re);
  if (!match) {
    throw new Error(`No \`\`\`${lang} block found in ${mdPath}`);
  }
  return match[1];
}

function run(cmd, args, cwd, env = {}) {
  return spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    env: { ...process.env, ...env },
  });
}

function assertPass(label, res) {
  if (res.error || res.status !== 0) {
    console.error(`\n[FAIL] ${label} (exit=${res.status ?? 'ERR'})`);
    if (res.error) console.error(res.error);
    if (res.stdout) console.error('--- STDOUT ---\n' + res.stdout);
    if (res.stderr) console.error('--- STDERR ---\n' + res.stderr);
    throw new Error(`Assertion failed: ${label}`);
  }
  console.log(`  [PASS] ${label}`);
}

function assertFail(label, res) {
  if (!res.error && res.status === 0) {
    console.error(`\n[FAIL] Expected failure but got exit 0: ${label}`);
    if (res.stdout) console.error('--- STDOUT ---\n' + res.stdout);
    if (res.stderr) console.error('--- STDERR ---\n' + res.stderr);
    throw new Error(`Expected failure: ${label}`);
  }
  console.log(`  [PASS] ${label} (failed as expected, exit=${res.status})`);
}

const workDir = mkdtempSync(join(tmpdir(), 'svs-rust-snippets-'));
const sharedTarget = join(tmpdir(), 'svs-rust-snippets-target');
mkdirSync(sharedTarget, { recursive: true });
const cargoEnv = { CARGO_TARGET_DIR: sharedTarget };

console.log(`[check-rust-snippets] Workspace: ${workDir}`);
console.log(`[check-rust-snippets] Shared target cache: ${sharedTarget}\n`);

try {
  // 1. Copy shipped scripts into temp workspace
  mkdirSync(join(workDir, 'scripts'), { recursive: true });
  copyFileSync(
    join(REPO_ROOT, 'stacks', 'rust', 'scripts', 'rust-dev.mjs'),
    join(workDir, 'scripts', 'rust-dev.mjs')
  );
  copyFileSync(
    join(REPO_ROOT, 'stacks', 'rust', 'scripts', 'check-rust-security.mjs'),
    join(workDir, 'scripts', 'check-rust-security.mjs')
  );

  // 2. Test rust-dev.mjs init --scaffold & idempotency
  assertPass(
    'rust-dev.mjs init --scaffold (greenfield)',
    run('node', ['scripts/rust-dev.mjs', 'init', '--scaffold'], workDir, cargoEnv)
  );
  const secondInit = run('node', ['scripts/rust-dev.mjs', 'init'], workDir, cargoEnv);
  assertPass('rust-dev.mjs init (idempotent second run)', secondInit);
  if (secondInit.stdout.includes('created')) {
    throw new Error('Second rust-dev.mjs init unexpectedly recreated files:\n' + secondInit.stdout);
  }

  // 3. Extract verbatim snippets from all 6 Rust skills
  const protoSnippet = extractFirstBlock('rust-code-organization', 'rust');
  const apiSnippet = extractFirstBlock('rust-async-axum', 'rust');
  const storeSnippet = extractFirstBlock('rust-persistence', 'rust');
  const tuiSnippet = extractFirstBlock('rust-ui-tui-tauri', 'rust');
  const testingSnippet = extractFirstBlock('rust-testing', 'rust');
  const xtaskSnippet = extractFirstBlock('rust-workspace', 'rust');

  // 4. Write full multi-crate workspace exercising every snippet verbatim
  writeFileSync(
    join(workDir, 'Cargo.toml'),
    `[workspace]
resolver = "3"
members = ["crates/*", "xtask"]

[workspace.package]
edition = "2024"
rust-version = "1.89"
license = "MIT OR Apache-2.0"

[workspace.lints.rust]
unsafe_code = "warn"

[workspace.lints.clippy]
all = { level = "warn", priority = -1 }
unwrap_used = "deny"
expect_used = "deny"
dbg_macro = "deny"
todo = "deny"
undocumented_unsafe_blocks = "deny"
await_holding_lock = "deny"

[workspace.dependencies]
anyhow = "1"
axum = "0.8"
cargo_metadata = "0.19"
crossterm = "0.29"
rusqlite = { version = "0.37", features = ["bundled"] }
secrecy = "0.10"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
sqlite-vec = "0.1"
thiserror = "2"
tokio = { version = "1", default-features = false }
tokio-util = "0.7"
tower = "0.5"
tower-http = { version = "0.6", features = ["limit", "timeout", "trace"] }
uuid = { version = "1", features = ["v7", "serde"] }
`
  );

  // crates/my-proto (rust-code-organization verbatim)
  mkdirSync(join(workDir, 'crates', 'my-proto', 'src'), { recursive: true });
  writeFileSync(
    join(workDir, 'crates', 'my-proto', 'Cargo.toml'),
    `[package]
name = "my-proto"
version = "0.1.0"
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish = false

[lints]
workspace = true

[dependencies]
thiserror.workspace = true
uuid.workspace = true
`
  );
  const protoLib = `#![forbid(unsafe_code)]\n\n${protoSnippet}`;
  writeFileSync(join(workDir, 'crates', 'my-proto', 'src', 'lib.rs'), protoLib);

  // crates/my-api (rust-async-axum verbatim + rust-testing verbatim)
  mkdirSync(join(workDir, 'crates', 'my-api', 'src'), { recursive: true });
  mkdirSync(join(workDir, 'crates', 'my-api', 'tests'), { recursive: true });
  writeFileSync(
    join(workDir, 'crates', 'my-api', 'Cargo.toml'),
    `[package]
name = "my-api"
version = "0.1.0"
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish = false

[lints]
workspace = true

[dependencies]
axum.workspace = true
serde.workspace = true
serde_json.workspace = true
thiserror.workspace = true
tokio = { workspace = true, features = ["net", "rt"] }
tokio-util.workspace = true
tower-http.workspace = true

[dev-dependencies]
tokio = { workspace = true, features = ["macros", "rt-multi-thread"] }
tower = { workspace = true, features = ["util"] }
`
  );
  writeFileSync(join(workDir, 'crates', 'my-api', 'src', 'lib.rs'), apiSnippet);
  writeFileSync(
    join(workDir, 'crates', 'my-api', 'tests', 'healthz.rs'),
    `#![allow(clippy::unwrap_used, clippy::expect_used)]\n\n${testingSnippet}`
  );

  // crates/my-store (rust-persistence verbatim)
  mkdirSync(join(workDir, 'crates', 'my-store', 'src'), { recursive: true });
  writeFileSync(
    join(workDir, 'crates', 'my-store', 'Cargo.toml'),
    `[package]
name = "my-store"
version = "0.1.0"
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish = false

[lints]
workspace = true

[dependencies]
rusqlite.workspace = true
sqlite-vec.workspace = true
`
  );
  writeFileSync(join(workDir, 'crates', 'my-store', 'src', 'lib.rs'), storeSnippet);

  // crates/my-tui (rust-ui-tui-tauri verbatim)
  mkdirSync(join(workDir, 'crates', 'my-tui', 'src'), { recursive: true });
  writeFileSync(
    join(workDir, 'crates', 'my-tui', 'Cargo.toml'),
    `[package]
name = "my-tui"
version = "0.1.0"
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish = false

[lints]
workspace = true

[dependencies]
crossterm.workspace = true
`
  );
  writeFileSync(join(workDir, 'crates', 'my-tui', 'src', 'lib.rs'), tuiSnippet);

  // xtask (rust-workspace verbatim + tiny main wrapper)
  mkdirSync(join(workDir, 'xtask', 'src'), { recursive: true });
  writeFileSync(
    join(workDir, 'xtask', 'Cargo.toml'),
    `[package]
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
cargo_metadata.workspace = true
`
  );
  writeFileSync(
    join(workDir, 'xtask', 'src', 'main.rs'),
    `${xtaskSnippet}\nfn main() -> Result<()> {\n    check_deps()\n}\n`
  );

  // Remove scaffolded unused apps/demo if present so workspace members match cleanly
  rmSync(join(workDir, 'apps'), { recursive: true, force: true });

  // 5. Positive end-to-end checks on verbatim snippets
  assertPass(
    'rust-dev.mjs check-workspace (positive)',
    run('node', ['scripts/rust-dev.mjs', 'check-workspace'], workDir, cargoEnv)
  );
  assertPass(
    'check-rust-security.mjs --strict (positive)',
    run('node', ['scripts/check-rust-security.mjs', '--strict'], workDir, cargoEnv)
  );
  assertPass(
    'cargo fmt --all -- --check (verbatim formatting of all 6 Rust skills)',
    run('cargo', ['fmt', '--all', '--', '--check'], workDir, cargoEnv)
  );
  assertPass(
    'cargo clippy --workspace --all-targets -- -D warnings',
    run('cargo', ['clippy', '--workspace', '--all-targets', '--', '-D', 'warnings'], workDir, cargoEnv)
  );
  assertPass(
    'cargo test --workspace',
    run('cargo', ['test', '--workspace'], workDir, cargoEnv)
  );
  assertPass(
    'cargo test --workspace --doc',
    run('cargo', ['test', '--workspace', '--doc'], workDir, cargoEnv)
  );
  assertPass(
    'cargo run --package xtask -- check-deps',
    run('cargo', ['run', '--package', 'xtask', '--', 'check-deps'], workDir, cargoEnv)
  );
  assertPass(
    'rust-dev.mjs verify -p my-proto',
    run('node', ['scripts/rust-dev.mjs', 'verify', '-p', 'my-proto'], workDir, cargoEnv)
  );
  assertPass(
    'rust-dev.mjs check-workspace from nested subdir (crates/my-proto)',
    run(
      'node',
      [join(workDir, 'scripts', 'rust-dev.mjs'), 'check-workspace'],
      join(workDir, 'crates', 'my-proto'),
      cargoEnv
    )
  );

  // 6. Negative assertions (prove every invariant actually catches regressions)

  // Neg 1: SecretString inside #[derive(Debug)] passes; raw String api_key fails
  const secPath = join(workDir, 'crates', 'my-api', 'src', 'sec_cfg.rs');
  writeFileSync(
    secPath,
    `use secrecy::SecretString;\n#[derive(Debug)]\npub struct SafeCfg {\n    pub api_key: SecretString,\n}\n`
  );
  assertPass(
    'check-rust-security --strict allows SecretString in #[derive(Debug)]',
    run('node', ['scripts/check-rust-security.mjs', '--strict'], workDir, cargoEnv)
  );
  writeFileSync(
    secPath,
    `#[derive(Debug)]\npub struct UnsafeCfg {\n    pub api_key: String,\n}\n`
  );
  assertFail(
    'check-rust-security --strict flags raw String api_key in #[derive(Debug)]',
    run('node', ['scripts/check-rust-security.mjs', '--strict'], workDir, cargoEnv)
  );
  rmSync(secPath, { force: true });

  // Neg 2: Missing [lints] workspace = true
  const tuiCargoPath = join(workDir, 'crates', 'my-tui', 'Cargo.toml');
  const origTuiCargo = readFileSync(tuiCargoPath, 'utf8');
  writeFileSync(tuiCargoPath, origTuiCargo.replace('[lints]\nworkspace = true\n', ''));
  assertFail(
    'check-workspace catches missing [lints] workspace = true',
    run('node', ['scripts/rust-dev.mjs', 'check-workspace'], workDir, cargoEnv)
  );
  assertFail(
    'check-rust-security --strict catches missing [lints] workspace = true',
    run('node', ['scripts/check-rust-security.mjs', '--strict'], workDir, cargoEnv)
  );
  writeFileSync(tuiCargoPath, origTuiCargo);

  // Neg 3: Commented-out #![forbid(unsafe_code)] in my-proto
  const protoLibPath = join(workDir, 'crates', 'my-proto', 'src', 'lib.rs');
  writeFileSync(protoLibPath, protoLib.replace('#![forbid(unsafe_code)]', '// #![forbid(unsafe_code)]'));
  assertFail(
    'check-workspace catches commented-out #![forbid(unsafe_code)]',
    run('node', ['scripts/rust-dev.mjs', 'check-workspace'], workDir, cargoEnv)
  );
  assertFail(
    'check-rust-security --strict catches commented-out #![forbid(unsafe_code)]',
    run('node', ['scripts/check-rust-security.mjs', '--strict'], workDir, cargoEnv)
  );
  writeFileSync(protoLibPath, protoLib);

  // Neg 4: std::fs inside my-proto
  writeFileSync(protoLibPath, protoLib + '\n#[allow(dead_code)]\nfn bad() { let _ = std::fs::metadata("."); }\n');
  assertFail(
    'check-workspace catches std::fs in *-proto crate',
    run('node', ['scripts/rust-dev.mjs', 'check-workspace'], workDir, cargoEnv)
  );
  writeFileSync(protoLibPath, protoLib);

  // Neg 5: Transitive/direct tokio in my-proto caught by xtask check-deps
  const protoCargoPath = join(workDir, 'crates', 'my-proto', 'Cargo.toml');
  const origProtoCargo = readFileSync(protoCargoPath, 'utf8');
  writeFileSync(protoCargoPath, origProtoCargo + 'tokio.workspace = true\n');
  assertFail(
    'xtask check-deps catches forbidden tokio in *-proto',
    run('cargo', ['run', '--package', 'xtask', '--', 'check-deps'], workDir, cargoEnv)
  );
  writeFileSync(protoCargoPath, origProtoCargo);

  // Neg 6: Broken sibling crate caught when running rust-dev.mjs check from another crate subdir
  const apiLibPath = join(workDir, 'crates', 'my-api', 'src', 'lib.rs');
  writeFileSync(apiLibPath, apiSnippet + '\nfn broken_sibling() { let x: u32 = "nope"; }\n');
  assertFail(
    'rust-dev.mjs check from crates/my-proto catches broken sibling crates/my-api',
    run(
      'node',
      [join(workDir, 'scripts', 'rust-dev.mjs'), 'check'],
      join(workDir, 'crates', 'my-proto'),
      cargoEnv
    )
  );
  writeFileSync(apiLibPath, apiSnippet);

  console.log('\n[check-rust-snippets] ALL POSITIVE & NEGATIVE ASSERTIONS PASSED.');
} finally {
  if (existsSync(workDir)) {
    rmSync(workDir, { recursive: true, force: true });
  }
}
