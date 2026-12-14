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
    @Test func gradeAndUndoAcrossReplicas() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let a = root.appending(path: "A"), b = root.appending(path: "B")
        try await Collection(folder: a).seedReplica()
        try FileManager.default.copyItem(at: a, to: b)
        let config = ["key": String(repeating: "a", count: 64), "token": String(repeating: "b", count: 64),
                      "url": "http://127.0.0.1:4181/v1/changes"]
        for folder in [a,b] {
            try JSONEncoder().encode(config).write(to: folder.appending(path: "orbit-sync.json"))
        }
        let mac = Collection(folder: a), phone = Collection(folder: b)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let first = try #require(try await phone.next(deck.deckId))
        let stale = try #require(try await mac.next(deck.deckId))
        #expect(first.cardID == stale.cardID)
        let unchanged = try #require(try await mac.next(deck.deckId, preserving: stale.id))
        #expect(unchanged.id == stale.id && unchanged.started == stale.started)
        try await phone.grade(first.id, .easy)
        let packet = try await phone.firstChange()
        #expect(try await mac.applyOrbit(1, id: packet.id, body: packet.body))
        #expect(try await !phone.applyOrbit(1, id: packet.id, body: packet.body))
        await #expect(throws: OrbitError.self) { try await mac.grade(stale.id, .again) }
        #expect(try await mac.detail(first.cardID).history.count == 1)
        let advanced = try #require(try await mac.next(deck.deckId, preserving: stale.id))
        #expect(advanced.id != stale.id && advanced.cardID != first.cardID)
        #expect(advanced.remaining == first.remaining - 1)
        try await phone.undo()
        let undo = try await phone.firstChange()
        #expect(try await mac.applyOrbit(2, id: undo.id, body: undo.body))
        #expect(try await mac.detail(first.cardID).history.isEmpty)
        let restored = try #require(try await mac.next(deck.deckId, preserving: advanced.id))
        #expect(restored.remaining == first.remaining)
        #expect(try await mac.library().days.last?.count == 0)
    }
}
