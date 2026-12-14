import Foundation
import Testing
@testable import OrbitAnki

private struct Envelope: Decodable, Sendable {
    let id: String
    let body: String
}

extension Collection {
    fileprivate func firstChange() throws -> Envelope {
        let page = try call("OrbitSync", ["action":"pending"])
        let entries: [Object] = try page.read("packets")
        return try JSONDecoder().decode(Envelope.self, from: JSONSerialization.data(withJSONObject: entries[0]))
    }

    fileprivate func seedReplica() throws {
        try sampleDeck()
        try call("CloseCollection")
    }
}

struct OrbitSyncTests {
    private func replicas(at root: URL) async throws -> (Collection, Collection) {
        let a = root.appending(path: "A"), b = root.appending(path: "B")
        try await Collection(folder: a).seedReplica()
        try FileManager.default.copyItem(at: a, to: b)
        let config = ["key": String(repeating: "a", count: 64), "token": String(repeating: "b", count: 64),
                      "url": "http://127.0.0.1:4181/v1/changes"]
        for folder in [a,b] {
            try JSONEncoder().encode(config).write(to: folder.appending(path: "orbit-sync.json"))
        }
        return (Collection(folder: a), Collection(folder: b))
    }

    @Test func gradeAndUndoAcrossReplicas() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let first = try #require(try await phone.next(deck.deckId))
        let stale = try #require(try await mac.next(deck.deckId))
        #expect(first.cardID == stale.cardID)
        let unchanged = try #require(try await mac.next(deck.deckId, preserving: stale.id))
        #expect(unchanged.id == stale.id && unchanged.started == stale.started)
        try await phone.grade(first.id, .easy)
        let packet = try await phone.firstChange()
        #expect(try await mac.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted"))
        #expect(try await !phone.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted"))
        await #expect(throws: OrbitError.self) { try await mac.grade(stale.id, .again) }
        #expect(try await mac.detail(first.cardID).history.count == 1)
        let advanced = try #require(try await mac.next(deck.deckId, preserving: stale.id))
        #expect(advanced.id != stale.id && advanced.cardID != first.cardID)
        #expect(advanced.remaining == first.remaining - 1)
        try await phone.undo()
        let undo = try await phone.firstChange()
        #expect(try await mac.applyOrbit(2, id: undo.id, body: undo.body, verdict: "accepted"))
        #expect(try await mac.detail(first.cardID).history.isEmpty)
        let restored = try #require(try await mac.next(deck.deckId, preserving: advanced.id))
        #expect(restored.remaining == first.remaining)
        #expect(try await mac.library().days.last?.count == 0)
    }

    @Test func compareOfflineGradesAndRestoreOnPhone() async throws {
        struct Inbox: Decodable {
            struct Row: Decodable {
                let kind, id, version: String
                let canRestore: Bool
            }
            let entries: [Row]
            let total: Int
        }
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await mac.decks().first(where: { $0.due > 0 }))
        let local = try #require(try await mac.next(deck.deckId))
        let remote = try #require(try await phone.next(deck.deckId))
        #expect(local.cardID == remote.cardID)
        try await mac.grade(local.id, .easy)
        try await phone.grade(remote.id, .good)
        let first = try await mac.firstChange()
        let second = try await phone.firstChange()
        for device in [mac, phone] {
            _ = try await device.applyOrbit(1, id: first.id, body: first.body, verdict: "accepted")
            _ = try await device.applyOrbit(2, id: second.id, body: second.body, verdict: "conflict")
        }
        let raw = try await phone.orbitConflictPage(nil)
        let entry = try #require(JSONDecoder().decode(Inbox.self, from: Data(raw.utf8)).entries.first)
        #expect(entry.kind == "review" && entry.canRestore)
        _ = try await phone.orbitResolveConflict(entry.id, entry.version, "restore")
        let decision = try await phone.firstChange()
        for device in [mac, phone] {
            _ = try await device.applyOrbit(3, id: decision.id, body: decision.body, verdict: "accepted")
            let resolved = try await device.orbitConflictPage(nil)
            #expect(try JSONDecoder().decode(Inbox.self, from: Data(resolved.utf8)).total == 0)
            let detail = try await device.detail(local.cardID)
            #expect(detail.reviews == 1 && detail.history.first?.rating == 3)
            #expect(try await device.library().days.last?.ratings == [0, 0, 1, 0])
        }
    }
}
