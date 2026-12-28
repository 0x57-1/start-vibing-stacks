---
name: rust-persistence
version: 1.1.1
description: Rust persistence patterns — SQLite with rusqlite (>= 0.41 bundled) + optional sqlite-vec + WAL + versioned SQL migrations, and PostgreSQL with SQLx/SeaORM/Diesel. Use when designing schemas, migrations, vector search, or DB access in Rust.
---

# Rust Persistence (SQLite + sqlite-vec & PostgreSQL / SQLx)

## Critical Rules (read first)

1. **Parameterized SQL ONLY:** use `rusqlite::params![...]` / `named_params!{}` or `sqlx::query("... $1 ...").bind(...)`. Never build SQL with `format!`, `push_str`, or string concatenation on untrusted values.
2. **Mandatory SQLite pragmas on every connection open:**
   - `PRAGMA journal_mode = WAL;`
   - `PRAGMA synchronous = NORMAL;`
   - `PRAGMA foreign_keys = ON;`
   - `PRAGMA busy_timeout = 5000;`
   - `PRAGMA temp_store = MEMORY;`
3. **Never block Tokio with `rusqlite`:** run SQLite operations inside `tokio::task::spawn_blocking` or behind a dedicated single-writer actor thread; open read connections with `OpenFlags::SQLITE_OPEN_READ_ONLY` when serving concurrent readers.
4. **Versioned, idempotent migrations:** track applied schema versions in a `_migrations` table (optionally with `blake3` checksums) inside a `BEGIN IMMEDIATE` transaction so partial upgrades roll back cleanly.
5. **Isolate SQLite files when lifecycles diverge (optional pattern):** single-DB apps use one `migrations/` folder; daemons with distinct write/retention workloads can split into separate SQLite files (e.g. `state.db`, `memory.db`, `traffic.db` with `migrations/<db>/0001_init.sql`) to eliminate write-lock contention.
6. **`rusqlite` + `sqlx` compatibility note:** when a workspace uses BOTH `rusqlite` and `sqlx` 0.9+ (even for Postgres-only), pin `rusqlite` `0.41–0.43` (or keep them in separate workspaces), because `rusqlite 0.44` conflicts with `sqlx 0.9`'s `libsqlite3-sys` resolution.

## `rusqlite` (>= 0.41, `bundled`) + `sqlite-vec` Setup (Clippy-Clean & Checked)

Keep `sqlite3_auto_extension` FFI isolated in ONE leaf persistence crate (never in `*-proto`), check the return code, and document the ABI invariant:

```rust
use rusqlite::{ffi, Connection, OpenFlags};
use std::{
    ffi::{c_char, c_int},
    path::Path,
    sync::OnceLock,
};

type AutoExtFn = unsafe extern "C" fn(
    *mut ffi::sqlite3,
    *mut *mut c_char,
    *const ffi::sqlite3_api_routines,
) -> c_int;

static SQLITE_VEC_INIT: OnceLock<Result<(), c_int>> = OnceLock::new();

#[expect(unsafe_code, reason = "sqlite3_auto_extension FFI registration")]
pub fn register_sqlite_vec() -> rusqlite::Result<()> {
    let status = *SQLITE_VEC_INIT.get_or_init(|| {
        // SAFETY: `sqlite_vec::sqlite3_vec_init` exports SQLite's auto-extension C ABI
        // and is registered once before opening connections; return code is verified.
        let rc = unsafe {
            let init_fn: AutoExtFn = std::mem::transmute::<*const (), AutoExtFn>(
                sqlite_vec::sqlite3_vec_init as *const (),
            );
            ffi::sqlite3_auto_extension(Some(init_fn))
        };
        if rc == ffi::SQLITE_OK { Ok(()) } else { Err(rc) }
    });
    status.map_err(|rc| rusqlite::Error::SqliteFailure(ffi::Error::new(rc), None))
}

pub fn open_wal_db(path: &Path) -> rusqlite::Result<Connection> {
    register_sqlite_vec()?;
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
    )?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;
         PRAGMA temp_store = MEMORY;",
    )?;
    Ok(conn)
}
```

- **Storage permissions:** create the parent data directory with private mode (`0700` on Unix / private ACL on Windows) and keep SQLite files (`.db`, `-wal`, `-shm`) at `0600` when storing local session or metadata state; use encrypted storage (SQLCipher or AEAD-encrypted columns via `rust-security`) for sensitive payloads and protect backups with the same permissions.

## PostgreSQL (`sqlx` / `SeaORM` / `Diesel`)

- Prefer **`sqlx`** with compile-time verified `sqlx::query!` / `sqlx::query_as!` + `sqlx::migrate!()` and offline `.sqlx/` query cache for CI (`SQLX_OFFLINE=true`).
- Bound pool size (`PgPoolOptions::new().max_connections(...).acquire_timeout(...)`) and set statement timeouts on untrusted search endpoints.
- For complex Postgres indexing, JSONB, partitioning, and `EXPLAIN`, defer to `postgres-patterns`.

## See Also

- `database-migrations` — zero-downtime migration safety across SQL engines
- `postgres-patterns` — PostgreSQL JSONB, partial indexes, isolation levels, pooling
- `rust-async-axum` — offloading blocking SQLite work off Tokio workers
- `rust-security` — AEAD column/vault encryption and secret hygiene
