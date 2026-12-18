import Foundation
import Synchronization
import Testing
@testable import OrbitAnki

private extension Collection {
    func flagFirstCard() throws -> Int {
        let updated = try rows("""
            WITH chosen AS (SELECT min(id) FROM cards)
            UPDATE cards SET flags=3 WHERE id IN chosen RETURNING id
            """, [])
        return try #require(updated.first?.first as? Int)
    }

    func checkWakeAfterCommit(_ events: @Sendable () -> [String]) throws {
        _ = try pendingPage(64, after: nil)
        _ = try rows("SELECT id FROM cards LIMIT 1", [])
        #expect(events().isEmpty)
        _ = try rows("""
            CREATE TEMP TRIGGER fail_flag BEFORE INSERT ON orbit_outbox
            BEGIN SELECT RAISE(ABORT,'journal interrupted'); END
            """, [])
        #expect(throws: OrbitError.self) { try flagFirstCard() }
        _ = try rows("DROP TRIGGER fail_flag", [])
        #expect(events().isEmpty)
        _ = try flagFirstCard()
        #expect(events() == ["onCollectionWake"])
    }

    // A saved method can be called from outside the study-set editor.
    // The bridge must discover the write from the committed outbox even
    // when no feature-specific code knows a network poll is in progress.
    func saveThroughCallback(id: String, events: @Sendable () -> [String]) throws {
        let dispatch = self.call
        _ = try pendingPage(64, after: nil)
        _ = try dispatch("OrbitSync", ["action": "studySets"])
        #expect(events().isEmpty)
        let set: Object = ["id": id, "name": "Callback",
                           "refs": [["note_guid": "sample", "card_ord": 0]]]
        let input: Object = ["action": "editStudySet", "edit": ["op": "create", "set": set]]
        _ = try rows("""
            CREATE TEMP TRIGGER fail_set BEFORE INSERT ON orbit_outbox
            BEGIN SELECT RAISE(ABORT,'journal interrupted'); END
            """, [])
        #expect(throws: OrbitError.self) { _ = try dispatch("OrbitSync", input) }
        #expect(events().isEmpty)
        _ = try rows("DROP TRIGGER fail_set", [])
        _ = try dispatch("OrbitSync", input)
        #expect(events() == ["onCollectionWake"])
    }

    func flagAndQueue(_ id: Int) throws -> [Int] {
        let flags = try rows("SELECT flags FROM cards WHERE id=?", [id])
        let flag = try #require(flags.first?.first as? Int)
        let count: Int = try call("OrbitSync", ["action": "status"]).read("pending")
        return [flag, count]
    }
}

extension OrbitSyncTests {
    @Test func rawWriteWakesIdlePoll() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        _ = try await replicas(at: root)
        let events = Mutex<[String]>([])
        let author = Collection(folder: root.appending(path: "A"), wakeSync: { name in
            events.withLock { $0.append(name) }
        })
        try await author.checkWakeAfterCommit { events.withLock { $0 } }
    }

    @Test func savedCommandWakesIdlePollAfterCommit() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (_, reader) = try await replicas(at: root)
        let events = Mutex<[String]>([])
        let author = Collection(folder: root.appending(path: "A"), wakeSync: { name in
            events.withLock { $0.append(name) }
        })
        let id = UUID().uuidString.lowercased()
        try await author.saveThroughCallback(id: id) { events.withLock { $0 } }
        let packet = try await author.firstChange()
        _ = try await reader.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted")
        #expect(try await reader.studySet(id).name == "Callback")
    }

    // Exercise Swift's DBCommand entry point. A call returning rows can
    // still be a write. Restart before any ordinary scheduler transaction
    // could accidentally flush the change on the first device's behalf.
    @Test func rawWriteSurvivesRestartAndReplaysOnce() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (author, reader) = try await replicas(at: root)
        let id = try await author.flagFirstCard()
        try await author.closeShelfForRestart()
        let reopened = Collection(folder: root.appending(path: "A"), requiresPairing: true)
        try #require(try await reopened.flagAndQueue(id) == [3, 1])
        let packet = try await reopened.firstChange()
        #expect(try await reader.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted"))
        #expect(try await reader.flagAndQueue(id) == [3, 0])
        _ = try await reopened.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted")
        #expect(try await reopened.flagAndQueue(id) == [3, 0])
    }
}
