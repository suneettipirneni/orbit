import Foundation
import Testing
@testable import OrbitAnki

extension OrbitSyncTests {
    @Test func damagedFirstImportDoesNotBlockOfflineGrades() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let folder = root.appending(path: "B")
        let file = folder.appending(path: "study-sets.json")
        let damaged = Data("{".utf8)
        try damaged.write(to: file)

        // Even the first operation after launch must work without the
        // shelf. A failed shelf write must not leave a second packet.
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let card = try #require(try await phone.next(deck.deckId))
        await #expect(throws: DecodingError.self) {
            try await phone.editMembership(.init(op: .create, name: "Exam", refs: [StudyRef(note_guid: "new", card_ord: 1)]))
        }
        #expect(try await phone.pendingOperations() == 0)
        try await phone.grade(card.id, .easy)
        try await phone.closeShelfForRestart()

        let reopened = Collection(folder: folder)
        #expect(try await reopened.pendingOperations() == 1)
        let upload = try await reopened.firstChange()
        _ = try await mac.applyOrbit(1, id: upload.id, body: upload.body, verdict: "accepted")
        _ = try await reopened.applyOrbit(1, id: upload.id, body: upload.body, verdict: "accepted")
        #expect(try await reopened.pendingOperations() == 0)
        #expect(try await reopened.savedGrades() == [4])
        #expect(try await mac.savedGrades() == [4])
        #expect(try Data(contentsOf: file) == damaged)
    }

    @Test func damagedLegacyShelfCannotHideAnImportedSet() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let folder = root.appending(path: "B")
        let file = folder.appending(path: "study-sets.json")
        let ref = StudyRef(note_guid: "chapter", card_ord: 0)
        let original = StudySet(name: "Exam", refs: [ref])
        try JSONEncoder().encode(StudyShelf(sets: [original])).write(to: file)
        let id = try #require(try await phone.studySets().last?.id)
        let upload = try await phone.firstChange()
        _ = try await mac.applyOrbit(1, id: upload.id, body: upload.body, verdict: "accepted")
        _ = try await phone.applyOrbit(1, id: upload.id, body: upload.body, verdict: "accepted")
        try await phone.closeShelfForRestart()

        // A backup restored the old JSON incompletely. The receipt and
        // the paired database survived, as did the other device's copy.
        let damaged = Data("{".utf8)
        try damaged.write(to: file, options: .atomic)
        let reopened = Collection(folder: folder)
        let sets = try await reopened.studySets().dropFirst()
        #expect(sets.count == 1 && sets.first?.id == id && sets.first?.refs == [ref])
        #expect(try Data(contentsOf: file) == damaged)
        try await reopened.editMembership(.init(op: .delete, name: "Exam", id: id))
        let deletion = try await reopened.firstChange()
        _ = try await mac.applyOrbit(2, id: deletion.id, body: deletion.body, verdict: "accepted")
        #expect(try await mac.studySets().last?.deletedAt != nil)
    }

    @Test func repairedShelfRetriesTheFirstImportAndKeepsPrivateHistory() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let file = root.appending(path: "B/study-sets.json")
        let damaged = Data("{".utf8)
        try damaged.write(to: file)
        await #expect(throws: DecodingError.self) { _ = try await phone.studySets() }
        #expect(try Data(contentsOf: file) == damaged)

        let ref = StudyRef(note_guid: "chapter", card_ord: 0)
        let original = StudySet(name: "Exam", refs: [ref])
        let repaired = StudyShelf(sets: [original], recent: [ref: .now])
        try JSONEncoder().encode(repaired).write(to: file, options: .atomic)
        let id = try #require(try await phone.studySets().last?.id)
        let upload = try await phone.firstChange()
        _ = try await mac.applyOrbit(1, id: upload.id, body: upload.body, verdict: "accepted")
        #expect(try await mac.studySet(id).name == "Exam")
        #expect(try await mac.history().isEmpty)
        #expect(try await phone.history().map(\.ref) == [ref])
        #expect(try JSONDecoder().decode(StudyShelf.self, from: Data(contentsOf: file)).recent.isEmpty)
    }

    @Test func localShelfDecodeFailureNeverOverwritesTheOnlyCopy() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let local = Collection(folder: root)
        try await local.seedTestCards()
        let file = root.appending(path: "study-sets.json")
        let damaged = Data("{".utf8)
        try damaged.write(to: file)
        await #expect(throws: DecodingError.self) {
            try await local.editMembership(.init(op: .replace, name: "Exam", refs: [StudyRef(note_guid: "new", card_ord: 1)]))
        }
        #expect(try Data(contentsOf: file) == damaged)
    }
}
