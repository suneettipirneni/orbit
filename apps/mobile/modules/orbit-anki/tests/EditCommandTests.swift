import Foundation
import Testing
@testable import OrbitAnki

extension OrbitSyncTests {
    @Test func savedEditsSurviveNewerPeerChangesAndRestart() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let turn = try #require(try await phone.next(deck.deckId))
        let noteID = String(repeating: "c", count: 32)
        let moveID = String(repeating: "d", count: 32)
        var draft = try await phone.detail(turn.cardID).draft
        draft.fields[0] = "Planet"
        let note = try EditTicket.note(noteID, draft)
        let move = try EditTicket.deck(moveID, name: "Planets", deck: deck.deckId, expected: deck.name)

        // Model two lost bridge replies followed by successful background
        // sync. A retry cannot rely on either packet still being queued.
        try await phone.save(draft, commandID: noteID)
        _ = try await phone.saveDeck("Planets", id: deck.deckId, expectedPath: deck.name, commandID: moveID)
        for cursor in 1...2 {
            let change = try await phone.firstChange()
            for replica in [mac, phone] {
                _ = try await replica.applyOrbit(cursor, id: change.id, body: change.body, verdict: "accepted")
            }
        }
        #expect(try await !mac.savedEdit(note))
        #expect(try await !mac.savedEdit(move))
        var newer = try await mac.detail(turn.cardID).draft
        newer.fields[0] = "Mercury"
        try await mac.save(newer)
        _ = try await mac.saveDeck("Solar System", id: deck.deckId, expectedPath: "Planets")
        for cursor in 3...4 {
            let change = try await mac.firstChange()
            for replica in [phone, mac] {
                _ = try await replica.applyOrbit(cursor, id: change.id, body: change.body, verdict: "accepted")
            }
        }

        try await phone.closeShelfForRestart()
        let reopened = Collection(folder: root.appending(path: "B"))
        #expect(try await reopened.savedEdit(note))
        #expect(try await reopened.savedEdit(move))
        try await reopened.save(draft, commandID: noteID)
        _ = try await reopened.saveDeck("Planets", id: deck.deckId, expectedPath: deck.name, commandID: moveID)
        #expect(try await reopened.detail(turn.cardID).draft.fields[0] == "Mercury")
        let current = try await reopened.decks().first { $0.deckId == deck.deckId }
        #expect(current?.name == "Solar System")
        let different = try EditTicket.note(noteID, newer)
        await #expect(throws: (any Error).self) { try await reopened.savedEdit(different) }
    }
}
