import Foundation
import Testing
@testable import OrbitAnki

private extension Collection {
    func closeProfile() throws { try call("CloseCollection") }

    // Simulate a partial database restore without touching the queued
    // ciphertext. These statements run only on the disposable test copy.
    func loseStream(removeTable: Bool) throws {
        _ = try rows(removeTable ? "DROP TABLE orbit_stream" : "DELETE FROM orbit_stream", [])
    }

    func reviewCount() throws -> Int {
        try #require(rows("SELECT count(*) FROM revlog", []).first?.first as? Int)
    }
}

struct ProfileRecoveryTests {
    @Test func pauseBelongsToOneReplicaAndPreservesOfflineGrades() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await OrbitSyncTests().replicas(at: root)
        #expect(try await phone.orbitPause(true) == true)
        #expect(try await mac.orbitPause(nil) == false)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let turn = try #require(try await phone.next(deck.deckId))
        try await phone.grade(turn.id, .easy)
        let queued = try await phone.firstChange()
        try await phone.closeProfile()

        let reopened = Collection(folder: root.appending(path: "B"), requiresPairing: true)
        // Exercise both native entry points before the React provider
        // has a chance to restore the setting or stop its timers.
        await #expect(throws: OrbitError.self) { _ = try await reopened.pendingPage(64, after: nil) }
        await #expect(throws: OrbitError.self) {
            _ = try await reopened.transfers.plan(owner: reopened)
        }
        #expect(try await reopened.orbitPause(nil) == true)
        #expect(try await reopened.detail(turn.cardID).history.count == 1)
        #expect(try await reopened.orbitPause(false) == false)
        let saved = try await reopened.firstChange()
        #expect(saved.id == queued.id && saved.body == queued.body)
        // Rust must still see the unsent operation after the app restarts.
        // The other device receiving it cannot retire the sender's copy.
        let request = try journalRequest("uploadStatus", ["operationId": saved.id])
        let pending = try await reopened.orbitJournal(request)
        #expect(pending.contains("\"pending\""))
        #expect(try await mac.applyOrbit(1, id: saved.id, body: saved.body, verdict: "accepted"))
        #expect(try await mac.detail(turn.cardID).history.count == 1)
        #expect(try await reopened.orbitJournal(request).contains("\"pending\""))
        _ = try await reopened.applyOrbit(1, id: saved.id, body: saved.body, verdict: "accepted")
        let recorded = try await reopened.orbitJournal(request)
        let receipt = try #require(JSONSerialization.jsonObject(with: Data(recorded.utf8)) as? [String: Any])
        #expect(receipt["state"] as? String == "recorded")
        #expect(receipt["operationId"] as? String == saved.id)
        #expect(receipt["cursor"] as? Int == 1)
    }

    @Test func missingDatabaseOrLinkKeepsTheOfflineGradeRecoverable() async throws {
        let files = FileManager.default
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? files.removeItem(at: root) }
        let (mac, phone) = try await OrbitSyncTests().replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let turn = try #require(try await phone.next(deck.deckId))
        try await phone.grade(turn.id, .easy)
        let packet = try await phone.firstChange()
        try await phone.closeProfile()

        let folder = root.appending(path: "B")
        let database = folder.appending(path: "collection.anki2")
        let backup = root.appending(path: "original.anki2")
        let config = folder.appending(path: "orbit-sync.json")
        let savedLink = root.appending(path: "original.json")
        let reopened = Collection(folder: folder, requiresPairing: true)
        try files.moveItem(at: database, to: backup)
        await #expect(throws: OrbitError.self) { try await reopened.openIfNeeded() }
        #expect(!files.fileExists(atPath: database.path))
        try Data().write(to: database)
        await #expect(throws: OrbitError.self) { try await reopened.openIfNeeded() }
        #expect(try Data(contentsOf: database).isEmpty)
        try files.removeItem(at: database)
        try files.moveItem(at: backup, to: database)

        // A database with no link might look local. Its enrollment row
        // must protect it even if the caller doesn't know it was paired.
        try files.moveItem(at: config, to: savedLink)
        await #expect(throws: OrbitError.self) { try await Collection(folder: folder).openIfNeeded() }
        try files.moveItem(at: savedLink, to: config)

        // Retry on the same actor. A failed open cannot cache an empty
        // database or create a second ID for the original answer.
        let restored = try await reopened.firstChange()
        #expect(restored.id == packet.id && restored.body == packet.body)
        #expect(try await reopened.reviewCount() == 1)
        #expect(try await mac.applyOrbit(1, id: restored.id, body: restored.body, verdict: "accepted"))
        #expect(try await mac.reviewCount() == 1)
    }

    @Test func survivingMediaJournalPreventsAccidentalLocalStartup() async throws {
        let files = FileManager.default
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? files.removeItem(at: folder) }
        // Leave the media folder intact. Its absence would independently
        // stop startup and hide a missing check for the journal.
        for name in ["collection.media", "orbit-media"] {
            try files.createDirectory(at: folder.appending(path: name), withIntermediateDirectories: true)
        }
        let collection = Collection(folder: folder)
        await #expect(throws: OrbitError.self) { try await collection.openIfNeeded() }
        #expect(!files.fileExists(atPath: folder.appending(path: "collection.anki2").path))
    }

    @Test func missingMediaRootDoesNotBecomeADeletionOfEveryFile() async throws {
        let files = FileManager.default
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? files.removeItem(at: root) }
        let (mac, phone) = try await OrbitSyncTests().replicas(at: root)
        let folder = root.appending(path: "B")
        let media = folder.appending(path: "collection.media")
        let original = root.appending(path: "saved")
        _ = try await phone.transfers.localStatus(owner: phone)
        try await phone.closeProfile()
        try files.moveItem(at: media, to: original)
        let reopened = Collection(folder: folder)
        await #expect(throws: OrbitError.self) { _ = try await reopened.transfers.localStatus(owner: reopened) }
        #expect(!files.fileExists(atPath: media.path))
        try files.moveItem(at: original, to: media)
        try await reopened.openIfNeeded()
        await #expect(throws: OrbitError.self) { _ = try await reopened.transfers.localStatus(owner: mac) }
        #expect(try await reopened.transfers.localStatus(owner: reopened) != "null")
    }

    @Test(arguments: [true, false])
    func missingStreamDoesNotTurnAnOfflineGradeIntoALocalProfile(removeTable: Bool) async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (_, phone) = try await OrbitSyncTests().replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let turn = try #require(try await phone.next(deck.deckId))
        try await phone.grade(turn.id, .easy)
        _ = try await phone.firstChange()
        try await phone.loseStream(removeTable: removeTable)
        try await phone.closeProfile()

        let folder = root.appending(path: "B")
        let linked = Collection(folder: folder)
        await #expect(throws: OrbitError.self) { try await linked.openIfNeeded() }
        try FileManager.default.removeItem(at: folder.appending(path: "orbit-sync.json"))
        let unlinked = Collection(folder: folder)
        await #expect(throws: OrbitError.self) { try await unlinked.openIfNeeded() }
    }

    @Test func aLinkAloneCannotEnrollAnUnrelatedLibrary() async throws {
        let files = FileManager.default
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? files.removeItem(at: root) }
        let folder = root.appending(path: "original")
        let selected = Collection(folder: folder, requiresPairing: true)
        await #expect(throws: OrbitError.self) { try await selected.openIfNeeded() }
        #expect(!files.fileExists(atPath: folder.path))

        let original = Collection(folder: folder)
        try await original.seedTestCards()
        try await original.closeProfile()
        _ = try await OrbitSyncTests().replicas(at: root)
        let link = folder.appending(path: "orbit-sync.json")
        try files.copyItem(at: root.appending(path: "B/orbit-sync.json"), to: link)
        await #expect(throws: OrbitError.self) { try await selected.openIfNeeded() }
        try files.removeItem(at: link)
        let local = Collection(folder: folder)
        #expect(try await local.decks().contains(where: { $0.due > 0 }))
        #expect(try await local.orbitLocalStatus() == "null")
    }
}
