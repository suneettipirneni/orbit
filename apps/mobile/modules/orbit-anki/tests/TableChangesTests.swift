import Foundation
import Synchronization
import Testing
@testable import OrbitAnki

struct TableChangesTests {
    @Test func observesUnpairedWritesWithoutEchoingReads() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let changes = Mutex<Set<String>>([])
        let db = Collection(folder: folder) { names in
            changes.withLock { $0.formUnion(names) }
        }
        let deck = try await db.saveDeck("Local")
        try await db.save(NoteDraft(deckID: deck, fields: ["Planet?", "Mars"]))
        let turn = try #require(try await db.next(deck))
        #expect(changes.withLock { $0.isSuperset(of: ["decks", "notes", "cards"]) })
        changes.withLock { $0.removeAll() }
        _ = try await db.grade(turn.id, .easy, session: UUID().uuidString)
        #expect(changes.withLock { $0.isSuperset(of: ["cards", "revlog"]) })
        _ = try await db.library()
        changes.withLock { $0.removeAll() }
        _ = try await db.library()
        #expect(changes.withLock { $0.isEmpty })
    }
}
