---
name: rust-persistence
version: 1.0.0
description: Rust persistence patterns — isolated SQLite databases with rusqlite (>= 0.41 bundled) + sqlite-vec + WAL + blake3, versioned SQL migrations, and PostgreSQL with SQLx/SeaORM/Diesel. Use when designing schemas, migrations, vector search, or DB access in Rust.
---

# Rust Persistence (SQLite + sqlite-vec & PostgreSQL / SQLx)

## Critical Rules (read first)

1. **Parameterized SQL ONLY:** use `rusqlite::params![...]` / `named_params!{}` or `sqlx::query("... $1 ...").bind(...)`. Never build SQL with `format!`, `push_str`, or string concatenation on untrusted values.
2. **Isolate SQLite databases by lifecycle:** separate operational state (`state.db`), long-term embeddings/recall (`memory.db`), and append-only audit/egress logs (`traffic.db`) with independent migration folders (`migrations/{state,memory,traffic}/0001_init.sql`) so write contention, backup retention, and compaction stay decoupled.
3. **Mandatory SQLite pragmas on every connection open:**
   - `PRAGMA journal_mode = WAL;`
   - `PRAGMA synchronous = NORMAL;`
   - `PRAGMA foreign_keys = ON;`
   - `PRAGMA busy_timeout = 5000;`
   - `PRAGMA temp_store = MEMORY;`
4. **Never block Tokio with `rusqlite`:** run SQLite operations inside `tokio::task::spawn_blocking` or behind a dedicated single-writer actor thread; open read connections with `OpenFlags::SQLITE_OPEN_READ_ONLY` when serving concurrent readers.
5. **Versioned, idempotent migrations:** track applied schema versions in a `_migrations` table with `blake3` checksums inside a `BEGIN IMMEDIATE` transaction so partial upgrades roll back cleanly.

## `rusqlite` (>= 0.41, `bundled`) + `sqlite-vec` Setup

```rust
use rusqlite::{ffi::sqlite3_auto_extension, Connection, OpenFlags};
use std::sync::Once;

static INIT_SQLITE_VEC: Once = Once::new();

pub fn register_sqlite_vec() {
    INIT_SQLITE_VEC.call_once(|| {
        // SAFETY: sqlite_vec::sqlite3_vec_init matches SQLite's auto-extension C ABI
        // and is registered once before opening connections.
        unsafe {
            sqlite3_auto_extension(Some(std::mem::transmute(
                sqlite_vec::sqlite3_vec_init as *const (),
            )));
        }
    });
}

pub fn open_wal_db(path: &std::path::Path) -> rusqlite::Result<Connection> {
    register_sqlite_vec();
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

- Keep `register_sqlite_vec()` isolated inside the single persistence crate (e.g. `crates/agent-store`), while keeping `crates/*-proto` and business logic crates `#![forbid(unsafe_code)]`.
- Use `blake3::hash(...)` for content-addressed deduplication, migration integrity verification, and tamper-evident audit chains in `traffic.db`.
- Set `0600` file permissions on SQLite files (`.db`, `-wal`, `-shm`) when storing local session state or secrets metadata.

## PostgreSQL (`sqlx` / `SeaORM` / `Diesel`)

- Prefer **`sqlx`** with compile-time verified `sqlx::query!` / `sqlx::query_as!` + `sqlx::migrate!()` and offline `.sqlx/` query cache for CI.
- Bound pool size (`PgPoolOptions::new().max_connections(...).acquire_timeout(...)`) and set statement timeouts on untrusted search endpoints.
- For complex Postgres indexing, JSONB, partitioning, and `EXPLAIN`, defer to `postgres-patterns`.

## See Also

- `database-migrations` — zero-downtime migration safety across SQL engines
- `postgres-patterns` — PostgreSQL JSONB, partial indexes, isolation levels, pooling
- `rust-async-axum` — offloading blocking SQLite work off Tokio workers
