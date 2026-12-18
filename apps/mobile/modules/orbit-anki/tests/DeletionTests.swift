import Foundation
import Testing
@testable import OrbitAnki

// Existing sync scenarios perform both steps immediately. Only tests
// can skip presenting the local preview to a person.
extension Collection {
    func deleteDeck(_ id: String) throws {
        try confirmDeletion(.deck, id: id, revision: deletionPreview(.deck, id: id).revision)
    }

    func deleteNote(_ id: String) throws {
        try confirmDeletion(.note, id: id, revision: deletionPreview(.note, id: id).revision)
    }
}

struct DeletionTests {
    @Test func gradeDownloadedDuringConfirmationProtectsNoteAndDeck() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await OrbitSyncTests().replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let turn = try #require(try await mac.next(deck.id))
        let note = try #require(try await phone.detail(turn.cardID).draft.id)
        let branch = try await phone.deletionPreview(.deck, id: deck.id)
        let item = try await phone.deletionPreview(.note, id: note)
        #expect(branch.deleted == 6 && branch.path == "Astronomy")
        #expect(item.deleted == 1)
        try await mac.grade(turn.id, .easy)
        let grade = try await mac.firstChange()
        _ = try await phone.applyOrbit(1, id: grade.id, body: grade.body, verdict: "accepted")
        await #expect(throws: OrbitError.self) {
            try await phone.confirmDeletion(.note, id: note, revision: item.revision)
        }
        await #expect(throws: OrbitError.self) {
            try await phone.confirmDeletion(.deck, id: deck.id, revision: branch.revision)
        }
        #expect(try await phone.detail(turn.cardID).history.count == 1)
        #expect(try await phone.decks().reduce(0, { $0 + $1.totalIncludingChildren }) == 6)
    }
}
