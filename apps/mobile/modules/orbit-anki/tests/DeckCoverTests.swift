import Foundation
import Testing
@testable import OrbitAnki

@Test func coversFollowDeckIDsAndResetIndependently() async throws {
    let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: folder) }
    let db = Collection(folder: folder)
    let parent = try await db.saveDeck("Science")
    let child = try await db.saveDeck("Science::Anatomy")
    let art = #"{"tone":"iris","scene":"forest","symbol":"anatomy","lettering":"serif"}"#
    try await db.saveCover(parent, json: art)
    try await db.saveCover(child, json: art)
    _ = try await db.saveDeck("Science::Biology", id: child)
    let rows = try await db.decks().flatMap(\.branch)
    #expect(rows.first { $0.deckId == child }?.name == "Biology")
    #expect(try await db.libraryItems().orbitDeckCovers[child]?.scene == "forest")
    try await db.saveCover(child, json: "null")
    let updated = try await db.libraryItems().orbitDeckCovers
    #expect(updated[child] == nil)
    #expect(updated[parent]?.symbol == "anatomy")
}
