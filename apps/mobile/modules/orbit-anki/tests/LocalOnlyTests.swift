import Foundation
import Testing
@testable import OrbitAnki

private extension Collection {
    func hasSyncTables() throws -> Bool {
        try !rows("SELECT name FROM sqlite_schema WHERE name IN ('orbit_stream','orbit_outbox','orbit_media_jobs')", []).isEmpty
    }
}

struct LocalOnlyTests {
    @Test func firstLaunchThroughRestartNeedsNoServer() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let local = Collection(folder: folder)
        #expect(try await local.orbitPause(nil) == nil)
        #expect(try await local.orbitPause(true) == nil)
        #expect(try await local.orbitLocalStatus() == "null")
        #expect(try await local.transfers.localStatus(owner: local) == "null")
        let deck = try await local.saveDeck("Local")
        try await local.save(NoteDraft(deckID: deck, fields: ["Planet?", "Mars"]))
        let first = try #require(try await local.next(deck))
        var edit = try await local.detail(first.cardID).draft
        edit.fields[1] = "Venus"
        // A lost local reply can be recovered during this session.
        // The proof must disappear with the open connection.
        let editID = UUID().gradeTicket
        let moveID = UUID().gradeTicket
        let noteTicket = try EditTicket.note(editID, edit)
        let deckTicket = try EditTicket.deck(moveID, name: "Planets", deck: deck, expected: "Local")
        try await local.save(edit, commandID: editID)
        _ = try await local.saveDeck("Planets", id: deck, expectedPath: "Local", commandID: moveID)
        #expect(try await local.savedEdit(noteTicket))
        #expect(try await local.savedEdit(deckTicket))
        let turn = try #require(try await local.next(deck))
        let session = UUID().uuidString
        let steps = try await local.grade(turn.id, .easy, session: session)
        #expect(!steps.isEmpty)
        #expect(try await local.gradeResult(turn.id, .easy, session: session) == steps)
        #expect(try await local.gradeResult(turn.id, .good, session: session) == nil)
        #expect(try await local.gradeResult(turn.id, .easy, session: "other") == [])
        #expect(try await local.reviewProgress(session) == nil)
        #expect(try await !local.hasSyncTables())
        try await local.closeShelfForRestart()

        let reopened = Collection(folder: folder)
        #expect(try await reopened.gradeResult(turn.id, .easy, session: session) == nil)
        #expect(try await !reopened.savedEdit(noteTicket))
        #expect(try await !reopened.savedEdit(deckTicket))
        #expect(try await reopened.syncOrbit(wait: false) == nil)
        #expect(try await reopened.transfers.step(wait: false, owner: reopened) == nil)
        #expect(try await reopened.decks().contains { $0.deckId == deck && $0.name == "Planets" })
        let card = try await reopened.detail(turn.cardID)
        #expect(card.draft.fields[1] == "Venus")
        #expect(card.history.count == 1)
        #expect(try await !reopened.hasSyncTables())
        for path in ["orbit-account", "orbit-sync.json", "orbit-sync.paused", "orbit-media"] {
            #expect(!FileManager.default.fileExists(atPath: folder.appending(path: path).path))
        }
    }
}
