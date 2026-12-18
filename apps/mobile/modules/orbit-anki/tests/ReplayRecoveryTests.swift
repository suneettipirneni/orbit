import Foundation
import Testing
@testable import OrbitAnki

extension OrbitSyncTests {
    @Test func unreadableChangePausesAfterCommittedPrefixAndPreservesGrade() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        var rows: [Object] = []
        for (offset, name) in ["First", "Second", "Third"].enumerated() {
            try await mac.saveDeck(name, id: deck.deckId)
            let packet = try await mac.firstChange()
            let cursor = offset + 1
            rows.append(["cursor": cursor, "id": packet.id, "body": packet.body, "verdict": "accepted"])
            _ = try await mac.applyOrbit(cursor, id: packet.id, body: packet.body, verdict: "accepted")
        }
        func batch(_ range: Range<Int>, damaged: Bool) throws -> String {
            var entries = rows
            if damaged {
                let body: String = try entries[1].read("body")
                entries[1]["body"] = String(body.dropLast()) + (body.last == "0" ? "1" : "0")
            }
            if range.count == 1 {
                let row = entries[range.lowerBound]
                return try journalRequest("beginApply", ["cursor": range.lowerBound + 1, "packet": row, "verdict": "accepted"])
            }
            return try journalRequest("applyGroup", ["entries": Array(entries[range])])
        }
        struct Result: Decodable { let applied: Int }

        let prefix = try await phone.applyEntries(batch(0..<3, damaged: true))
        #expect(try JSONDecoder().decode(Result.self, from: Data(prefix.utf8)).applied == 1)
        #expect(try await phone.decks().contains { $0.name == "First" })
        let turn = try #require(try await phone.next(deck.deckId))
        try await phone.grade(turn.id, .good)
        let saved = try await phone.firstChange()
        let retry = try await phone.applyEntries(batch(1..<2, damaged: true))
        #expect(retry.contains("invalidPacket"))
        #expect(try await phone.pendingOperations() == 1)
        let fixed = try await phone.applyEntries(batch(1..<3, damaged: false))
        #expect(try JSONDecoder().decode(Result.self, from: Data(fixed.utf8)).applied == 2)
        #expect(try await phone.pendingOperations() == 1)
        // A grade also changes this deck's daily counters. Until its
        // own grade comes back at 4, the phone keeps the working deck
        // row on screen. The confirmed row already includes rename 3.
        #expect(try await phone.decks().contains { $0.name == "First" })
        #expect(try await phone.firstChange().id == saved.id)
        for device in [phone, mac] {
            _ = try await device.applyOrbit(4, id: saved.id, body: saved.body, verdict: "accepted")
            #expect(try await device.decks().contains { $0.name == "Third" })
            #expect(try await device.detail(turn.cardID).reviews == 1)
        }
    }
}
