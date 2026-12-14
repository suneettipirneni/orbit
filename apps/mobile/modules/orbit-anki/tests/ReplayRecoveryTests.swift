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
        func page(after cursor: Int, damaged: Bool) throws -> RelayPage {
            var response = rows
            if damaged {
                let body: String = try response[1].read("body")
                response[1]["body"] = String(body.dropLast()) + (body.last == "0" ? "1" : "0")
            }
            let input: Object = ["head": 3, "changes": Array(response.dropFirst(cursor))]
            return try RelayPage(JSONSerialization.data(withJSONObject: input), cursor: cursor,
                                 media: false, submitted: [:])
        }

        // The first rename is visible even though this page did not finish.
        // The third rename relies on the second, so it must remain invisible.
        let paused = try await phone.replayOrbit(page(after: 0, damaged: true), after: 0)
        #expect(paused.cursor == 1 && paused.invalidPacket == 2 && paused.changed && !paused.more)
        #expect(try await phone.decks().contains { $0.name == "First" })
        let turn = try #require(try await phone.next(deck.deckId))
        try await phone.grade(turn.id, .good)
        let saved = try await phone.firstChange()
        let retry = try await phone.replayOrbit(page(after: 1, damaged: true), after: 1)
        #expect(retry.cursor == 1 && retry.invalidPacket == 2 && !retry.changed && retry.pending == 1)
        let recovered = try await phone.replayOrbit(page(after: 1, damaged: false), after: 1)
        #expect(recovered.cursor == 3 && recovered.invalidPacket == nil && recovered.pending == 1)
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
