import Foundation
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

    func flagAndQueue(_ id: Int) throws -> [Int] {
        let flags = try rows("SELECT flags FROM cards WHERE id=?", [id])
        let flag = try #require(flags.first?.first as? Int)
        let count: Int = try call("OrbitSync", ["action": "status"]).read("pending")
        return [flag, count]
    }
}

extension OrbitSyncTests {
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
