import Foundation
import Testing
@testable import OrbitAnki

struct CollectionTests {
    @Test func offlineStudy() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        let deck = try await db.saveDeck("Languages::Italian")
        try await db.save(NoteDraft(deckID: deck, fields: ["A < B", "Ciao"], tags: "marked test"))
        let library = try await db.library()
        #expect(library.decks.first?.due == 1)
        #expect(library.total == 1)
        let ids = try await db.search("Ciao", scope: "tag:marked", deckID: deck)
        let row = try #require(try await db.page(ids).first)
        #expect(row.title == "A < B")
        #expect(row.marked)
        var draft = try await db.detail(row.id).draft
        draft.fields[1] = "Buongiorno"
        try await db.save(draft)
        let turn = try #require(try await db.next(deck))
        #expect(turn.face.back.contains("Buongiorno"))
        #expect(turn.intervals.count == 4)
        try await db.grade(turn.id, .easy)
        await #expect(throws: OrbitError.self) { try await db.grade(turn.id, .again) }
        #expect(try await db.next(deck) == nil)
        #expect(try await db.library().days.last?.ratings == [0, 0, 0, 1])
        let detail = try await db.detail(row.id)
        #expect(detail.history.first?.rating == 4)
        #expect(detail.deck == "Languages::Italian")
        #expect(try await db.library().forecast.reduce(0, +) == 1)
        try await db.undo()
        #expect(try await db.next(deck)?.cardID == row.id)
        #expect(try await db.library().days.last?.count == 0)
        try await db.deleteNote(try #require(draft.id))
        #expect(try await db.library().total == 0)
    }

    @Test func searchWindows() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        let deck = try await db.saveDeck("Large")
        let empty = try await db.browse("", scope: "", deckID: nil)
        #expect(empty.total == 0 && empty.cursor == nil)
        for number in 1...125 {
            try await db.save(NoteDraft(deckID: deck, fields: ["Item \(number)", "Answer"], tags: "marked"))
        }
        let all = try await db.browse("", scope: "", deckID: nil)
        let filtered = try await db.browse("Item", scope: "tag:marked", deckID: deck)
        let cancelled = try await db.browse("Item", scope: "", deckID: nil)
        let token = try #require(cancelled.cursor)
        await db.endSearch(token)
        await #expect(throws: OrbitError.self) { try await db.more(token) }
        let ids = try await db.search("", scope: "", deckID: nil)
        for first in [all, filtered] {
            #expect(first.total == 125 && first.rows.count == 60)
            let second = try await db.more(try #require(first.cursor))
            let last = try await db.more(try #require(second.cursor))
            #expect(last.rows.count == 5 && last.cursor == nil)
            #expect((first.rows + second.rows + last.rows).map(\.id) == ids)
        }
    }

    @Test func deckTransfer() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        try await db.sampleDeck()
        let deck = try #require(try await db.library().decks.first)
        let package = try await db.exportDeck(deck.id)
        defer { try? FileManager.default.removeItem(at: package.deletingLastPathComponent()) }
        let copy = Collection(folder: folder.appending(path: "copy"))
        _ = try await copy.importDeck(package, keepScheduling: true)
        #expect(try await copy.library().total == 6)
        _ = try await copy.importDeck(package, keepScheduling: false)
        #expect(try await copy.library().total == 6)
        try await db.saveDeck("Sky", id: deck.id)
        #expect(try await db.library().decks.first?.name == "Sky")
        try await db.deleteDeck(deck.id)
        #expect(try await db.library().total == 0)
    }
}
