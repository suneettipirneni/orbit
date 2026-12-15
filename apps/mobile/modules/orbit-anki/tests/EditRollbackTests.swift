import Foundation
import Testing
@testable import OrbitAnki

private extension Collection {
    // Abort a real save on its own connection. A mock failure before
    // entering the writer would never exercise transaction rollback.
    func rejectEditInsert(into table: String) throws {
        let trigger: StaticString
        switch table {
        case "orbit_outbox":
            trigger = """
                CREATE TEMP TRIGGER reject_edit BEFORE INSERT ON orbit_outbox
                BEGIN SELECT RAISE(ABORT,'edit interrupted'); END
                """
        case "orbit_edit_commands":
            trigger = """
                CREATE TEMP TRIGGER reject_edit BEFORE INSERT ON orbit_edit_commands
                BEGIN SELECT RAISE(ABORT,'edit interrupted'); END
                """
        default: throw OrbitError("Unknown edit fault target.")
        }
        _ = try rows(trigger, [])
    }

    func editQueueSize() throws -> Int {
        try call("OrbitSync", ["action": "status"]).read("pending")
    }
}

extension OrbitSyncTests {
    @Test(arguments: ["orbit_outbox", "orbit_edit_commands"])
    func interruptedEditorSaveCanRetryAfterRestart(table: String) async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first { $0.due > 0 })
        let turn = try #require(try await phone.next(deck.deckId))
        let original = try await phone.detail(turn.cardID).draft
        var draft = original
        draft.fields[0] = "Edited offline"
        let note = try EditTicket.note(UUID().gradeTicket, draft)
        let move = try EditTicket.deck(UUID().gradeTicket, name: "Space", deck: deck.deckId, expected: deck.name)

        // Both native writes must be atomic across three effects.
        //
        //   changed rows + encrypted packet + saved ticket -> commit
        //                        X                  X
        //                 either fault rolls back all three
        //
        // A surviving ticket would tell the editor to discard the draft.
        // A surviving packet could change the Mac after a failed save.
        try await phone.rejectEditInsert(into: table)
        await #expect(throws: OrbitError.self) { try await phone.save(draft, commandID: note.id) }
        await #expect(throws: OrbitError.self) {
            _ = try await phone.saveDeck("Space", id: deck.deckId, expectedPath: deck.name, commandID: move.id)
        }
        try await phone.closeShelfForRestart()
        let reopened = Collection(folder: root.appending(path: "B"))
        #expect(try await reopened.detail(turn.cardID).draft.fields == original.fields)
        #expect(try await reopened.decks().contains { $0.deckId == deck.deckId && $0.name == deck.name })
        #expect(try await !reopened.savedEdit(note))
        #expect(try await !reopened.savedEdit(move))
        #expect(try await reopened.editQueueSize() == 0)

        // The bridge can also lose a successful reply. Submit each
        // original ticket twice before either device goes back online.
        for _ in 0..<2 {
            try await reopened.save(draft, commandID: note.id)
            _ = try await reopened.saveDeck("Space", id: deck.deckId, expectedPath: deck.name, commandID: move.id)
        }
        #expect(try await reopened.savedEdit(note))
        #expect(try await reopened.savedEdit(move))
        try #require(try await reopened.editQueueSize() == 2)
        for cursor in 1...2 {
            let packet = try await reopened.firstChange()
            for replica in [mac, reopened] {
                _ = try await replica.applyOrbit(cursor, id: packet.id, body: packet.body, verdict: "accepted")
            }
        }
        #expect(try await reopened.editQueueSize() == 0)
        #expect(try await mac.detail(turn.cardID).draft.fields == draft.fields)
        #expect(try await mac.decks().contains { $0.deckId == deck.deckId && $0.name == "Space" })
    }
}
