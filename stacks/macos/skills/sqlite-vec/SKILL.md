---
name: sqlite-vec
version: 1.1.0
description: On-device nearest-neighbor & hybrid search (FTS5 + vec0 + RRF)
  for a SwiftUI app on Mac and iPhone. sqlite-vec runs inside the same SQLite
  file as GRDB. Use when the app ranks embeddings locally without a server.
  PostgreSQL pgvector stays on a server the user already runs.
---

# sqlite-vec (On-Device Vector & Hybrid Search)

The phone and the Mac do not host PostgreSQL. pgvector runs where a Postgres server already runs. On the device, the vector index is `sqlite-vec`, inside the GRDB SQLite file.

Add the `sqlite-vec` package in Xcode. Do not vendor the C source. Do not pin a version that this project has not resolved.

Load it on every connection, before a read — **always check the return code and free `err`**:

```swift
var config = Configuration()
config.prepareDatabase { db in
    var err: UnsafeMutablePointer<CChar>? = nil
    let rc = sqlite3_vec_init(db.sqliteConnection, &err, nil)
    if rc != SQLITE_OK {
        let msg = err.map { String(cString: $0) } ?? "sqlite3_vec_init failed (\(rc))"
        if let err { sqlite3_free(err) }
        throw DatabaseError(resultCode: ResultCode(rawValue: rc), message: msg)
    }
}
let pool = try DatabasePool(path: path, configuration: config)
```

The dimension (and quantization type: `float[N]`, `int8[N]`, or `bit[N]` for large corpora) is part of the table. A later embedding model with a different width is a new append-only migration.

```swift
migrator.registerMigration("item-vec-and-fts") { db in
    try db.execute(sql: """
        CREATE VIRTUAL TABLE item_vec USING vec0(
            embedding float[768] distance_metric=cosine
        )
    """)
    try db.execute(sql: """
        CREATE VIRTUAL TABLE item_fts USING fts5(
            title, body, content='item', content_rowid='id'
        )
    """)
}
```

## Writes & Hybrid Search (Vector + FTS5 + RRF)

- Insert with the item's integer `id` as `rowid`. Update `item`, `item_vec`, and `item_fts` inside **one `pool.write`** transaction.
- **Always bind query vectors & search terms with `arguments: [...]`** — never interpolate Swift strings into SQL.
- Combine semantic KNN (`SELECT rowid, distance FROM item_vec WHERE embedding MATCH ? AND k = 20 ORDER BY distance`) with keyword FTS5 (`SELECT rowid, bm25(item_fts) FROM item_fts WHERE item_fts MATCH ? LIMIT 20`) inside one `pool.read` and fuse ranks with Reciprocal Rank Fusion (`1 / (60 + rank)`).
- Observe `item` in SwiftUI with `ValueObservation` — never observe the `vec0` virtual table directly.

SwiftData remains the store when the records are models. The vectors then live in a GRDB file beside it, joined by the model's stable id. Do not open one file with both SwiftData and GRDB. CloudKit syncs the SwiftData or Core Data store. It does not sync a `vec0` table. A device that searches offline keeps the index in GRDB.

## See also

- `grdb-sqlite` — the pool, the file, WAL mode, parameterized SQL, and the migrator
- `apple-ai` — local embeddings (`MLXEmbedders` / Core ML) + `FoundationModels` RAG
- `apple-persistence` — SwiftData and Core Data
- `database-migrations` — a shipped migration is append-only
