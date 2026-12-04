---
name: apple-persistence
version: 1.1.0
description: SwiftData, Core Data, and CloudKit sync for a SwiftUI app
  on Mac or iPhone. Use when the app stores records on device or syncs
  them through iCloud. SQL you write is grdb-sqlite.
---

# Store on Mac and iPhone

A new SwiftUI app stores records in SwiftData. Core Data is the same family when the file already exists, or when the deployment target is older than macOS 14 or iOS 17. CloudKit syncs that store. It is not a second list the view queries. SQL you migrate yourself is `grdb-sqlite`.

A document app keeps the document as the file (`FileDocument`, `ReferenceFileDocument`, or `NSDocument`). Do not add an app-wide container beside the document unless the user asked for a library.

## SwiftData

`@Model` is a class. The container is created once, next to the `App`, and passed with `.modelContainer`. The view reads with `@Query` and writes through `@Environment(\.modelContext)`.

```swift
@main
struct ShelfApp: App {
    var body: some Scene {
        WindowGroup {
            ShelfView()
        }
        .modelContainer(for: Book.self)
    }
}
```

A change that only adds a stored property can ship on the automatic migration. Anything else uses `VersionedSchema` and `SchemaMigrationPlan` (macOS 15, iOS 18). On an older target, do not hand-edit the store file. Use Core Data or GRDB.

Work that is not the view runs on a `ModelActor`. The view does not open a second container.

## Core Data

Use Core Data when the store is already a Core Data file, or when SwiftData's migration cannot express the change. One stack: `NSPersistentContainer`, `viewContext` on the main actor, `automaticallyMergesChangesFromParent = true`, and a background context for the import. The SwiftUI read is `@FetchRequest`.

Do not open the same file with SwiftData and with Core Data.

A migration that the inferred mapping cannot do is a mapping model. Do not delete the store to "fix" it.

## CloudKit

Sync is a configuration of the store the view already uses.

- SwiftData: `ModelConfiguration` with `cloudKitDatabase: .automatic` or `.private`.
- Core Data: `NSPersistentCloudKitContainer`.

The iCloud capability and a CloudKit container are on the target. The user may be signed out. Read the account status and keep the local store working.

A store that syncs follows CloudKit's rules: no `@Attribute(.unique)`, relationships optional, every stored property optional or given a default. A large file is a `CKAsset`, not a byte column.

A widget or an extension that reads the same file uses an App Group. The container URL is `FileManager.default.containerURL(forSecurityApplicationGroupIdentifier:)`. The same URL is passed to `ModelConfiguration` or to the persistent store description. Mac and iPhone use that same call.

## Where the file is

With no App Group, the file is in Application Support. Create the directory before the first open. Sandbox on or off, the API is the same on Mac and iPhone.

## See also

- `grdb-sqlite` — SQLite when the model is SQL
- `sqlite-vec` — nearest neighbors beside those rows, on device
- `database-migrations` — do not rewrite a migration that already shipped
- `apple-metal` — GPU work, which does not belong in the store
