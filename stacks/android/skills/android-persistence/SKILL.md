---
name: android-persistence
version: 1.1.0
description: >-
  Choose and migrate native Android local storage with Room 3 (androidx.room3) +
  KSP, reactive SQLite queries, SQLCipher, SQLDelight .sq files, or Proto /
  Encrypted DataStore (datastore-tink AeadSerializer).
---

# Room 3, SQLDelight & DataStore (with `datastore-tink`)

Use **Room 3** (`androidx.room3:room3-runtime:3.0.x`, KSP-only, Kotlin/coroutine-first, paired with `androidx.sqlite:sqlite-bundled`) by default for new relational databases (Room 2.8.x coexists under `androidx.room` only for legacy apps or transitive WorkManager deps). Keep SQLDelight when the project owns SQL directly. Use DataStore (`androidx.datastore:datastore:1.3.x`) for small structured preferences, and **`androidx.datastore:datastore-tink:1.3.x` (`AeadSerializer`)** for encrypted secrets/tokens (replaces deprecated `EncryptedSharedPreferences`). API-only screens need no database.

## 1. Room (SQLite / Jetpack)

Apply KSP to the database module and add `room-compiler` through `ksp`. Keep one database instance per file. Expose observable queries as `Flow` and one-shot writes as suspending calls.

```kotlin
@Entity(tableName = "notes")
data class Note(@PrimaryKey val id: Long, val title: String)

@Dao
interface NoteDao {
    @Query("SELECT * FROM notes WHERE id = :id")
    fun observe(id: Long): Flow<Note?>

    @Upsert
    suspend fun save(note: Note)
}
```

- Bind parameters, index frequent lookups, and use `withTransaction` for related writes. Keep UI models separate from persisted entities.
- Set `exportSchema = true`, configure the Room Gradle plugin's schema directory, and commit exported `schemas/` JSON. Increment the database version per schema change.
- Use `@AutoMigration` for unambiguous changes, `AutoMigrationSpec` for renames, and explicit `Migration` steps for data transformations. Test every supported upgrade path. No destructive fallback for user data.
- When encrypted SQLite is required, use SQLCipher's Room-compatible open helper with a random passphrase protected by Android Keystore. Plan key recovery and test migration of existing files before rollout.

## 2. SQLDelight

Define tables and named, parameterized queries in `.sq` files. Use generated type-safe Kotlin APIs with the Android SQLite driver. Add numbered `.sqm` migrations alongside schema changes. Run the module's migration verification task against historical schemas and assert preserved data.

## 3. Proto DataStore

Define stable protobuf field numbers and reserve removed tags. Share one DataStore instance per file and apply atomic changes with `updateData`. Keep defaults safe for older records.

Protobuf is not encryption. For secrets, persist only Tink AEAD ciphertext in `bytes` fields (`android-security-integrity`). Treat decryption failure as a recovery event, not an empty preference. Clear account-scoped data on logout.
