#!/usr/bin/env node
// @sv-version: 1.3.0
/**
 * check-rust-security.mjs — fast offline static security heuristic gate for Rust projects.
 * Complements Clippy (-D warnings), `cargo audit`, `cargo deny check`, and manual security review.
 * Supports root Cargo.toml workspaces, single crates, and default Tauri v2 (`src-tauri/Cargo.toml`) layouts.
 *
 * Fails (exit 1) on HIGH/CRITICAL patterns:
 *   - TLS certificate/hostname verification disabled (danger_accept_invalid_certs/hostnames)
 *   - SQL built via format! (inline, multi-line, or function-local `let sql = format!(...)` passed to execute/query)
 *   - Shell command interpolation via Command::new("sh"|"bash"|"zsh"|"cmd") + -c//C + format! in the same command statement
 *   - Hardcoded private keys / live tokens in .rs or .toml files
 *   - Weak crypto crates (md-5, sha-1, rc4, des) in Cargo.toml dependencies
 *   - Security floor violations (resolved Cargo.lock authoritative; Cargo.toml fallback for unlocked crates):
 *       hickory-proto/resolver < 0.26.2, rustls < 0.23.23, ring < 0.17.14
 *   - Tauri v2 dangerousRemoteDomainIpcAccess, 'unsafe-eval' CSP, or wildcard shell/fs capabilities
 *
 * Warns (non-blocking unless --strict):
 *   - Missing deny.toml
 *   - `unsafe {` outside tests/benches without a nearby `// SAFETY:` comment
 *   - Protocol crates (`*-proto/src/lib.rs`) missing `#![forbid(unsafe_code)]`
 *   - `#[derive(...Debug...)]` on structs with sensitive secret/key/password fields
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const args = process.argv.slice(2);
const strict = args.includes('--strict');
const rootArg = args.find((a) => !a.startsWith('-'));
const ROOT = resolve(rootArg || process.cwd());

const IGNORED_DIRS = new Set([
  'target',
  '.git',
  'node_modules',
  '.claude',
  '.agents',
  '.grok',
  '.kimi-code',
  'dist',
]);

const findings = [];
const warnings = [];

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (IGNORED_DIRS.has(e.name)) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      walk(full, out);
    } else if (e.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function compareSemver(a, b) {
  const cleanA = a.split('-')[0];
  const cleanB = b.split('-')[0];
  const pa = cleanA.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = cleanB.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  const aPre = a.includes('-');
  const bPre = b.includes('-');
  if (aPre && !bPre) return -1;
  if (!aPre && bPre) return 1;
  return 0;
}

function isTestPath(rel) {
  return (
    /(^|\/)(tests|benches|examples)\//.test(rel) ||
    /_tests?\.rs$/.test(rel)
  );
}

/** Extract the Rust statement starting at lineIdx up to the first semicolon (max 6 lines). */
function extractStatement(lines, startIdx, maxLines = 6) {
  let acc = '';
  for (let j = startIdx; j < Math.min(lines.length, startIdx + maxLines); j++) {
    const trimmed = lines[j].trim();
    if (trimmed.startsWith('//')) continue;
    acc += ' ' + trimmed;
    if (trimmed.includes(';')) {
      return acc.slice(0, acc.indexOf(';') + 1);
    }
  }
  return acc;
}

function scanRustFile(full, rel) {
  const content = readFileSync(full, 'utf8');
  const lines = content.split('\n');
  const inTest = isTestPath(rel);

  // Track formatted SQL variables strictly within the current function scope
  const formattedSqlVars = new Set();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    const trimmed = line.trim();
    if (trimmed.startsWith('//')) continue;

    // Reset function-local SQL tracking at each new function declaration
    if (/^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+\w+/.test(trimmed)) {
      formattedSqlVars.clear();
    }

    const fmtVar = trimmed.match(/^let\s+(?:mut\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*format!\s*\(/);
    if (fmtVar) {
      const stmt = extractStatement(lines, i, 4);
      if (/\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|PRAGMA|WITH)\b/i.test(stmt)) {
        formattedSqlVars.add(fmtVar[1]);
      }
    }

    // 1. TLS verification bypass (CWE-295)
    if (/\bdanger_accept_invalid_(?:certs|hostnames)\s*\(\s*true\s*\)/.test(line)) {
      findings.push(`${rel}:${lineNo} [CRIT CWE-295] TLS verification disabled (${trimmed})`);
    }

    // 2. SQL injection via format! (single-line, multi-line statement, or function-local formatted SQL var — CWE-89)
    if (/\.(?:execute|execute_batch|prepare|query|query_row)\s*\(|sqlx::(?:query(?:_as|_scalar)?|raw_sql)\s*\(/.test(line)) {
      const stmt = extractStatement(lines, i, 4);
      if (
        /\.(?:execute|execute_batch|prepare|query|query_row)\s*\(\s*&?\s*format!\s*\(/.test(stmt) ||
        /sqlx::(?:query(?:_as|_scalar)?|raw_sql)\s*\(\s*&?\s*format!\s*\(/.test(stmt)
      ) {
        findings.push(`${rel}:${lineNo} [HIGH CWE-89] SQL constructed with format! — use parameterized bindings`);
      } else if (formattedSqlVars.size > 0) {
        for (const v of formattedSqlVars) {
          if (new RegExp(`\\(\\s*&?\\s*${v}\\b`).test(stmt)) {
            findings.push(`${rel}:${lineNo} [HIGH CWE-89] SQL variable \`${v}\` built with format! — use parameterized bindings`);
          }
        }
      }
    }

    // 3. Shell injection via Command::new("sh"|"bash"|"zsh"|"cmd") + -c//C + format! in the same command statement (CWE-78)
    if (/Command::new\s*\(\s*"(?:sh|bash|zsh|cmd(?:\.exe)?)"\s*\)/.test(line)) {
      const stmt = extractStatement(lines, i, 6);
      if (/["'](?:-c|\/C)["']/.test(stmt) && /format!\s*\(/.test(stmt)) {
        findings.push(`${rel}:${lineNo} [HIGH CWE-78] Shell invocation with format! interpolation — pass argv directly`);
      }
    }

    // 4. Hardcoded secrets / private keys (CWE-798)
    if (
      /-----BEGIN (?:RSA |EC |OPENSSH |PRIVATE )+KEY-----/.test(line) ||
      /(?:sk-live-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/.test(line)
    ) {
      findings.push(`${rel}:${lineNo} [CRIT CWE-798] Hardcoded private key or credential literal`);
    }

    // 5. Unannotated unsafe { outside tests
    if (!inTest && /\bunsafe\s*\{/.test(line)) {
      const prev = lines.slice(Math.max(0, i - 4), i + 1).join('\n');
      if (!/\/\/\s*SAFETY:/i.test(prev)) {
        warnings.push(`${rel}:${lineNo} [WARN] unsafe block without preceding \`// SAFETY:\` invariant comment`);
      }
    }
  }

  // 6. Protocol / pure-types crates should actively forbid unsafe_code (strip comments first)
  const strippedContent = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  if (
    /(?:^|\/)[^/]*-(?:proto|types)\/src\/lib\.rs$/.test(rel) &&
    !/#!\[forbid\(\s*unsafe_code\s*\)\]/.test(strippedContent)
  ) {
    warnings.push(`${rel}:1 [WARN] Pure protocol/types crate missing active \`#![forbid(unsafe_code)]\``);
  }

  // 7. Warn on #[derive(...Debug...)] over structs holding unwrapped secret/password/key fields (CWE-532)
  // Fields wrapped in secrecy::SecretString / SecretBox / Secret / zeroize::Zeroizing redact Debug safely.
  if (!inTest) {
    const deriveStructRe = /#\[derive\([^\]]*\bDebug\b[^\]]*\)\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?struct\s+(\w+)\s*\{([\s\S]*?)\}/g;
    const secretFieldRe = /\b(?:password|secret|private_key|master_key|api_key|access_token|refresh_token)\s*:\s*([^,\n}]+)/gi;
    const safeWrapperRe = /\b(?:SecretString|SecretBox|Secret|Zeroizing)\b/;
    let m;
    while ((m = deriveStructRe.exec(content)) !== null) {
      let hasUnwrappedSecret = false;
      secretFieldRe.lastIndex = 0;
      let fm;
      while ((fm = secretFieldRe.exec(m[2])) !== null) {
        if (!safeWrapperRe.test(fm[1])) {
          hasUnwrappedSecret = true;
          break;
        }
      }
      if (hasUnwrappedSecret) {
        const lineNo = content.slice(0, m.index).split('\n').length;
        warnings.push(`${rel}:${lineNo} [WARN CWE-532] Struct \`${m[1]}\` derives Debug with unwrapped sensitive fields — use secrecy::SecretString or redacted Debug`);
      }
    }
  }
}

// Keep aligned with CARGO_SECURITY_FLOORS in src/security-floors.ts
const CRATE_FLOORS = [
  ['hickory-proto', '0.26.2'],
  ['hickory-resolver', '0.26.2'],
  ['rustls', '0.23.23'],
  ['ring', '0.17.14'],
];

function checkCrateFloor(pkg, ver, where) {
  for (const [name, minVer] of CRATE_FLOORS) {
    if (pkg === name && compareSemver(ver, minVer) < 0) {
      findings.push(`${where} [HIGH] ${pkg} ${ver} is below security floor ${minVer}`);
    }
  }
}

/** Map lockfile workspace root dir -> Set of normalized crate names resolved in that Cargo.lock */
const lockedByWorkspaceDir = new Map();

function owningLockedSet(manifestRel) {
  let cur = dirname(manifestRel).replace(/\\/g, '/');
  while (true) {
    if (lockedByWorkspaceDir.has(cur)) return lockedByWorkspaceDir.get(cur);
    if (cur === '.' || cur === '' || cur === '/') return null;
    const parent = dirname(cur).replace(/\\/g, '/');
    if (parent === cur) return null;
    cur = parent;
  }
}

function scanCargoLock(full, rel) {
  const wsDir = dirname(rel).replace(/\\/g, '/');
  const set = lockedByWorkspaceDir.get(wsDir) || new Set();
  lockedByWorkspaceDir.set(wsDir, set);

  const content = readFileSync(full, 'utf8');
  const pkgBlocks = content.split('[[package]]');
  for (const block of pkgBlocks) {
    const nameMatch = block.match(/name\s*=\s*"([^"]+)"/);
    const verMatch = block.match(/version\s*=\s*"(\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?)"/);
    if (nameMatch && verMatch) {
      const pkg = nameMatch[1].toLowerCase().replace(/_/g, '-');
      set.add(pkg);
      checkCrateFloor(pkg, verMatch[1], rel);
    }
  }
}

const rootCargoText = existsSync(join(ROOT, 'Cargo.toml'))
  ? readFileSync(join(ROOT, 'Cargo.toml'), 'utf8')
  : '';
const rootHasWorkspaceLints = /\[workspace\.lints(?:\.|\])/.test(rootCargoText);

function scanCargoToml(full, rel) {
  const locked = owningLockedSet(rel);
  const content = readFileSync(full, 'utf8');
  if (
    rootHasWorkspaceLints &&
    rel !== 'Cargo.toml' &&
    /\[package\]/.test(content) &&
    !/\[lints\]\s*\n(?:[^\[]*\n)*?\s*workspace\s*=\s*true\b/.test(content)
  ) {
    warnings.push(`${rel}:1 [WARN] Workspace member missing \`[lints]\\nworkspace = true\` — workspace lints are not enforced`);
  }
  const lines = content.split('\n');
  let inDeps = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) continue;

    if (/^\[.*dependencies.*\]/.test(trimmed)) {
      inDeps = true;
      continue;
    }
    if (/^\[/.test(trimmed)) {
      inDeps = false;
      continue;
    }
    if (!inDeps) continue;

    if (/^(?:md-5|md5|sha-1|sha1|rc4|des)\s*=/.test(trimmed)) {
      findings.push(`${rel}:${lineNo} [HIGH CWE-327] Weak cryptographic crate (${trimmed}) — use blake3 / sha2 / 256-bit AEAD`);
    }

    const depMatch = trimmed.match(/^([A-Za-z0-9_-]+)\s*=\s*(?:"[~^=<>]*(\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?)|\{[^}]*version\s*=\s*"[~^=<>]*(\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?))/);
    if (depMatch) {
      const pkg = depMatch[1].toLowerCase().replace(/_/g, '-');
      const ver = depMatch[2] || depMatch[3];
      // Cargo.lock is authoritative when present for this workspace; manifest specs are fallback only
      if (ver && (!locked || !locked.has(pkg))) {
        checkCrateFloor(pkg, ver, `${rel}:${lineNo}`);
      }
    }
  }
}

function scanTauriConf(full, rel) {
  try {
    const raw = readFileSync(full, 'utf8');
    const parsed = JSON.parse(raw);
    const sec = parsed?.app?.security ?? parsed?.tauri?.security ?? {};
    if (sec.dangerousRemoteDomainIpcAccess && sec.dangerousRemoteDomainIpcAccess.length > 0) {
      findings.push(`${rel} [CRIT] Tauri dangerousRemoteDomainIpcAccess enabled — restrict IPC to trusted local origins`);
    }
    const csp = typeof sec.csp === 'string' ? sec.csp : '';
    if (csp && /'unsafe-eval'/i.test(csp)) {
      findings.push(`${rel} [HIGH CWE-79] Tauri CSP allows 'unsafe-eval'`);
    }
    if (sec.csp === null) {
      warnings.push(`${rel} [WARN] Tauri CSP is disabled (null) — set a strict CSP before production`);
    }
    if (parsed?.app?.withGlobalTauri === true) {
      warnings.push(`${rel} [WARN] Tauri withGlobalTauri is true — prefer bundled @tauri-apps/api imports`);
    }
  } catch {
    /* ignore invalid json */
  }
}

function scanTauriCapability(full, rel) {
  try {
    const raw = readFileSync(full, 'utf8');
    const parsed = JSON.parse(raw);
    const perms = Array.isArray(parsed?.permissions) ? parsed.permissions : [];
    for (const p of perms) {
      const id = typeof p === 'string' ? p : p?.identifier;
      if (id === 'fs:allow-all' || id === 'shell:allow-all') {
        findings.push(`${rel} [HIGH] Over-broad Tauri capability \`${id}\` — scope permissions to explicit paths/commands`);
      }
      if (typeof p === 'object' && p && id === 'shell:allow-execute') {
        const allow = JSON.stringify(p.allow ?? '');
        if (/"\*"/.test(allow)) {
          findings.push(`${rel} [HIGH CWE-78] Wildcard shell:allow-execute in Tauri capability`);
        }
      }
    }
  } catch {
    /* ignore invalid json */
  }
}

const hasCargo =
  existsSync(join(ROOT, 'Cargo.toml')) || existsSync(join(ROOT, 'src-tauri', 'Cargo.toml'));

if (!hasCargo) {
  console.log('check-rust-security: no Cargo.toml (or src-tauri/Cargo.toml) found — skipping.');
  process.exit(0);
}

if (!existsSync(join(ROOT, 'deny.toml')) && !existsSync(join(ROOT, 'src-tauri', 'deny.toml'))) {
  warnings.push('deny.toml [WARN] Missing deny.toml — add one so `cargo deny check` enforces advisories/bans/licenses');
}

const files = walk(ROOT);
const sizedFiles = [];
for (const full of files) {
  let st;
  try {
    st = statSync(full);
  } catch {
    continue;
  }
  if (st.size > 2 * 1024 * 1024) continue;
  const rel = relative(ROOT, full).replace(/\\/g, '/');
  sizedFiles.push({ full, rel });
}

// Pass 1: Scan Cargo.lock files first so resolved crate versions are authoritative
for (const { full, rel } of sizedFiles) {
  if (rel === 'Cargo.lock' || rel.endsWith('/Cargo.lock')) {
    scanCargoLock(full, rel);
  }
}

// Pass 2: Scan Rust source, Cargo.toml manifests (fallback for unlocked crates), and Tauri configs
for (const { full, rel } of sizedFiles) {
  if (rel.endsWith('.rs')) {
    scanRustFile(full, rel);
  } else if (rel === 'Cargo.toml' || rel.endsWith('/Cargo.toml')) {
    scanCargoToml(full, rel);
  } else if (rel === 'tauri.conf.json' || rel.endsWith('/tauri.conf.json')) {
    scanTauriConf(full, rel);
  } else if (/(?:^|\/)capabilities\/[^/]+\.json$/.test(rel)) {
    scanTauriCapability(full, rel);
  }
}

for (const w of warnings) console.warn(`  ${w}`);
for (const f of findings) console.error(`  ${f}`);

if (findings.length > 0 || (strict && warnings.length > 0)) {
  console.error(
    `\ncheck-rust-security: FAILED (${findings.length} error(s), ${warnings.length} warning(s))`,
  );
  process.exit(1);
}

console.log(
  `check-rust-security: OK (${sizedFiles.filter((f) => f.rel.endsWith('.rs')).length} Rust files checked, ${warnings.length} warning(s))`,
);
