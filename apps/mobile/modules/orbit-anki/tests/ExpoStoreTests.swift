import Foundation
import Synchronization
import Testing
@testable import OrbitAnki

extension OrbitSyncTests {
    @Test func expoStoreReplaysAfterRestartAndWakesOnlyOnCommit() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (author, reader) = try await replicas(at: root)
        try await author.closeShelfForRestart()
        let events = Mutex<[String]>([])
        let db = Collection(folder: root.appending(path: "A"), wakeSync: { name in
            events.withLock { $0.append(name) }
        })
        _ = try await db.pendingPage(64, after: nil)
        _ = try await db.orbitLocalStatus()
        #expect(events.withLock { $0.isEmpty })
        for i in 1...3 { _ = try await db.saveDeck("Peer \(i)") }
        #expect(events.withLock { $0 } == ["onCollectionWake"])
        let pending = try await db.pendingPage(64, after: nil)
        let page = try #require(JSONSerialization.jsonObject(with: Data(pending.utf8)) as? Object)
        let packets: [Object] = try page.read("packets")
        #expect(packets.count == 3)
        let suffix = try await db.pendingPage(256, after: packets[0].read("id"))
        let next = try #require(JSONSerialization.jsonObject(with: Data(suffix.utf8)) as? Object)
        #expect((next["packets"] as? [Object])?.count == 2)
        var batch = packets
        for i in batch.indices {
            batch[i]["cursor"] = i + 1
            batch[i]["verdict"] = "accepted"
        }
        func encode(_ rows: [Object]) throws -> String {
            String(decoding: try JSONSerialization.data(withJSONObject: rows), as: UTF8.self)
        }
        let saved = try await reader.applyEntries(encode(Array(batch.prefix(2))))
        let result = try #require(JSONSerialization.jsonObject(with: Data(saved.utf8)) as? Object)
        let applied: Int = try result.read("applied")
        #expect(applied > 0)
        try await reader.closeShelfForRestart()
        let resumed = Collection(folder: root.appending(path: "B"))
        for row in batch.dropFirst(applied) { _ = try await resumed.applyEntries(encode([row])) }
        #expect(try await resumed.decks().filter { $0.name.hasPrefix("Peer ") }.count == 3)
        await #expect(throws: OrbitError.self) { try await db.orbitJournal(journalRequest("enable")) }
        await #expect(throws: OrbitError.self) {
            try await db.orbitJournal(journalRequest("inspectConflicts", ["cardId": "9223372036854775808"]))
        }
        await #expect(throws: OrbitError.self) {
            try await db.transfers.journal(journalRequest("seedChunk"), owner: db)
        }
        let endpoint = try await db.relayEndpoint()
        await #expect(throws: OrbitError.self) {
            try await db.relayRequest(1, url: endpoint + "/other", headers: [:], body: "{}")
        }
        _ = try await db.orbitPause(true)
        await #expect(throws: OrbitError.self) { try await db.pendingPage(64, after: nil) }
        await #expect(throws: OrbitError.self) {
            try await db.relayRequest(2, url: endpoint, headers: [:], body: "{}")
        }
    }
}

extension OrbitSyncTests {
    @Test func expoMediaPlanCommitsAnIndependentCursor() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (author, reader) = try await replicas(at: root)
        let file = "collection.media/voice.mp3"
        let bytes = Data([1, 2, 3])
        try bytes.write(to: root.appending(path: "A/" + file))
        let plan = try await author.transfers.plan(owner: author)
        let payload = try #require(JSONSerialization.jsonObject(with: Data(plan.utf8)) as? Object)
        let packets: [Object] = try payload.read("packets")
        let packet = try #require(packets.first)
        let body: String = try packet.read("body")
        let id: String = try packet.read("id")
        let media = await reader.transfers
        _ = try await media.plan(owner: reader)
        let applied = try await media.journal(journalRequest("apply", ["cursor": 1, "packet": ["id": id, "body": body]]), owner: reader)
        #expect(applied.contains("media:voice.mp3"))
        #expect(try Data(contentsOf: root.appending(path: "B/" + file)) == bytes)
        let status = try await reader.orbitLocalStatus()
        let state = try #require(JSONSerialization.jsonObject(with: Data(status.utf8)) as? Object)
        #expect(state["cursor"] as? Int == 0)
        _ = try await reader.orbitPause(true)
        await #expect(throws: OrbitError.self) { try await media.plan(owner: reader) }
    }
}

func journalRequest(_ action: String, _ args: Object = [:]) throws -> String {
    var request = args
    request["action"] = action
    return String(decoding: try JSONSerialization.data(withJSONObject: request), as: UTF8.self)
}
