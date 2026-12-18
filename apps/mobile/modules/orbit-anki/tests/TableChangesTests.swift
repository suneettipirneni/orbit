import Foundation
import Synchronization
import Testing
@testable import OrbitAnki

struct TableChangesTests {
    @Test func observesUnpairedWritesWithoutEchoingReads() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let changes = Mutex<Set<String>>([])
        let rows = Mutex<[Int]>([])
        let db = Collection(folder: folder) { batch in
            let names = batch["tables"] as? [String] ?? []
            let images = (batch["rows"] as? Object)?["cards"] as? [Object] ?? []
            let ids = images.compactMap { ($0["after"] as? Object)?["id"] as? Int }
            rows.withLock { $0.append(contentsOf: ids) }
            changes.withLock { $0.formUnion(names) }
        }
        let deck = try await db.saveDeck("Local")
        try await db.save(NoteDraft(deckID: deck, fields: ["Planet?", "Mars"]))
        let turn = try #require(try await db.next(deck))
        #expect(changes.withLock { $0.isSuperset(of: ["decks", "notes", "cards"]) })
        changes.withLock { $0.removeAll() }
        rows.withLock { $0.removeAll() }
        _ = try await db.grade(turn.id, .easy, session: UUID().uuidString)
        #expect(changes.withLock { $0.isSuperset(of: ["cards", "revlog"]) })
        #expect(rows.withLock { !$0.isEmpty })
        _ = try await db.decks()
        _ = try await db.libraryItems()
        _ = try await db.todayTotals()
        _ = try await db.weekCounts()
        changes.withLock { $0.removeAll() }
        _ = try await db.decks()
        _ = try await db.libraryItems()
        _ = try await db.todayTotals()
        _ = try await db.weekCounts()
        #expect(changes.withLock { $0.isEmpty })
    }
}
