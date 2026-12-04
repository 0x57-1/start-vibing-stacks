---
name: grdb-sqlite
version: 1.2.0
description: SQLite through GRDB for a SwiftUI app on Mac or iPhone.
  Use when the store is SQL you migrate yourself. SwiftData and Core
  Data stay in apple-persistence.
---

# SQLite on Mac and iPhone

GRDB is the SQLite layer. Add the GRDB.swift package in Xcode. Do not vendor the source, and do not wrap the C API yourself.

Use it when the model is rows and SQL, when the deployment target is older than SwiftData, or when the migration has to be a script you can read. Do not also open that file with SwiftData or Core Data.

## Pool and file

`DatabasePool` is the connection. It allows a reader while a write runs. `DatabaseQueue` is only for a tool that never reads during a write.

```swift
let dir = try FileManager.default.url(
    for: .applicationSupportDirectory,
    in: .userDomainMask,
    appropriateFor: nil,
    create: true
)
let pool = try DatabasePool(path: dir.appendingPathComponent("app.sqlite").path)
```

A widget or an extension uses the App Group container URL instead of Application Support. Create the directory before the open. The same path code runs on Mac and iPhone.

The write is `pool.write`. The read is `pool.read`. A SwiftUI screen observes with `ValueObservation`. Do not import a second `@Query` next to SwiftData.

## Migrations

`DatabaseMigrator` registers named steps in order. A step that has already shipped is never edited. The next change is a new name. Generic lock and backfill rules are `database-migrations`. On a device the expand still happens in a later migration, not by rewriting the one users already ran.

```swift
var migrator = DatabaseMigrator()
migrator.registerMigration("item") { db in
    try db.create(table: "item") { t in
        t.autoIncrementedPrimaryKey("id")
        t.column("title", .text).notNull()
    }
}
try migrator.migrate(pool)
```

A row type conforms to `FetchableRecord` and `PersistableRecord`. The table name is the type, or `databaseTableName` when they differ.

## Encryption & Security

- **Always parameterize raw SQL**: use `db.execute(sql: "… WHERE id = ?", arguments: [id])` or GRDB's query interface — never interpolate Swift strings into SQL.
- File protection is the default. SQLCipher, through GRDB's encrypted package, is only when the user asked for a passphrase on the file. Store passphrases and API secrets in the **Apple Keychain**, never in `UserDefaults`, `@AppStorage`, or the repo.

## See also

- `sqlite-vec` — nearest neighbors in this same file
- `apple-persistence` — SwiftData, Core Data, and CloudKit
- `database-migrations` — a shipped migration is append-only
