---
name: apple-testing
version: 1.0.0
description: >
  Testing for native macOS & iOS Swift 6 apps — Swift Testing (@Test, #expect,
  parameterized tests), XCTest / XCUITest UI flows, in-memory GRDB + sqlite-vec
  vector search tests, and protocol-mocked FoundationModels / MLX AI tests.
  Use when writing or running tests on Apple platforms.
---

# Apple Native Testing (Swift Testing + GRDB/sqlite-vec + AI Mocks)

Prefer **Swift Testing** (`import Testing`) for all new unit and integration
tests; keep `XCTest` only for `XCUITest` UI automation and `XCTMetric`
performance benchmarks.

## 1. Swift Testing Basics (Swift 6 Strict Concurrency)

```swift
import Testing
@testable import MyApp

@Suite("Document Indexing")
struct DocumentIndexTests {
    @Test("Normalizes query whitespace", arguments: ["  hello ", "hello\n", "hello"])
    func normalize(input: String) {
        #expect(SearchQuery.normalize(input) == "hello")
    }

    @Test("Rejects empty document")
    func emptyThrows() {
        #expect(throws: IndexError.emptyContent) {
            try DocumentValidator.validate("")
        }
    }
}
```

## 2. Deterministic In-Memory GRDB + `sqlite-vec` Tests

Never write tests against the user's `Application Support` database. Use an
in-memory `DatabaseQueue` with `sqlite3_vec_init` registered in `Configuration`:

```swift
func makeTestDB() throws -> DatabaseQueue {
    var config = Configuration()
    config.prepareDatabase { db in
        var err: UnsafeMutablePointer<CChar>?
        let rc = sqlite3_vec_init(db.sqliteConnection, &err, nil)
        if rc != SQLITE_OK {
            let msg = err.map { String(cString: $0) } ?? "rc=\(rc)"
            if let err { sqlite3_free(err) }
            throw DatabaseError(resultCode: ResultCode(rawValue: rc), message: msg)
        }
    }
    let db = try DatabaseQueue(configuration: config)
    try AppMigrator.migrate(db)
    return db
}
```

Test both **FTS5** lexical recall and **vec0** cosine/L2 ordering using small
fixed float vectors (e.g., 4–8 dims) so tests execute in < 20 ms without
loading an embedding model.

## 3. Mocking On-Device AI (`FoundationModels` / MLX)

Wrap `LanguageModelSession` or `MLXLanguageModel` behind a thin `Sendable`
protocol so unit tests never depend on hardware availability or model downloads:

```swift
protocol Summarizer: Sendable {
    func summarize(_ text: String) async throws -> String
}

struct StubSummarizer: Summarizer {
    let output: String
    func summarize(_ text: String) async throws -> String { output }
}
```

Keep one optional integration test gated with `@Test(.enabled(if: SystemLanguageModel.default.isAvailable))` for real-device smoke checks.

## 4. CLI Commands

```bash
swift test                                        # SwiftPM packages
xcodebuild test -scheme MyApp -destination 'platform=macOS' CODE_SIGNING_ALLOWED=NO
```
