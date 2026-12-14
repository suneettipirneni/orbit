import Foundation
import Testing
@testable import OrbitAnki

struct WidgetTests {
    @Test func widgetTracksLibraryAndUndo() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = folder.appending(path: "study.json")
        let db = Collection(folder: folder, widgetFile: file)
        #expect(WidgetSnapshot.read(from: file) == nil)
        let deck = try await db.saveDeck("Languages::Italian")
        try await db.save(NoteDraft(deckID: deck, fields: ["Hello", "Ciao"]))
        await db.flushWidgets()
        let before = try #require(WidgetSnapshot.read(from: file))
        #expect(before.available == 1)
        #expect(before.newCards == 1)
        #expect(before.reviewed == 0)
        #expect(before.isCurrent(at: before.dayStart))
        #expect(before.isCurrent(at: .now))
        #expect(!before.isCurrent(at: before.nextDay))
        let text = try String(contentsOf: file, encoding: .utf8)
        #expect(!text.contains("Italian") && !text.contains("Ciao"))

        let turn = try #require(try await db.next(deck))
        try await db.grade(turn.id, .easy)
        await db.flushWidgets()
        let after = try #require(WidgetSnapshot.read(from: file))
        #expect(after.reviewed == 1)
        #expect(after.available == 0)
        #expect(after.forecast == (try await db.library()).forecast)
        try await db.undo()
        await db.flushWidgets()
        #expect(WidgetSnapshot.read(from: file) == before)

        try Data("invalid".utf8).write(to: file)
        #expect(WidgetSnapshot.read(from: file) == nil)
    }

    @Test func progressUsesLiveQueue() {
        typealias Progress = ReviewAttributes.ContentState
        #expect(Progress(reviewed: 0, remaining: 6).progress == 0)
        #expect(Progress(reviewed: 3, remaining: 3).progress == 0.5)
        #expect(Progress(reviewed: 6, remaining: 0).progress == 1)
    }
}
