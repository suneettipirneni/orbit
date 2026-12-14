import Foundation
import Testing
@testable import OrbitAnki

// The Node integration fixture supplies a one-use URL for a fresh collection.
// Standalone engine tests never contact an external service.
private struct ReplicaSeed: Decodable {
    let config: [String: String]
    let collection: Data
}

struct RelayTests {
    @Test(.enabled(if: ProcessInfo.processInfo.environment["ORBIT_TEST_SEED"] != nil))
    func roundTripToMac() async throws {
        let endpoint = try #require(ProcessInfo.processInfo.environment["ORBIT_TEST_SEED"])
        let url = try #require(URL(string: endpoint))
        try #require(url.host == "127.0.0.1")
        let (bytes, _) = try await URLSession.shared.data(from: url)
        let seed = try JSONDecoder().decode(ReplicaSeed.self, from: bytes)
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try seed.collection.write(to: root.appending(path: "collection.anki2"))
        try JSONEncoder().encode(seed.config).write(to: root.appending(path: "orbit-sync.json"))

        let phone = Collection(folder: root)
        let page = try #require(try await phone.syncOrbit(wait: false))
        #expect(page.changed && page.cursor == 1)
        let front = try await phone.firstField()
        #expect(front?.hasPrefix("From the Mac") == true)
        let turn = try #require(try await phone.next("1"))
        try await phone.grade(turn.id, .easy)
        let receipt = try #require(try await phone.syncOrbit(wait: false))
        #expect(receipt.cursor == 2 && receipt.pending == 0 && receipt.conflicts == 0)
    }
}

extension Collection {
    fileprivate func firstField() throws -> String? {
        try rows("SELECT flds FROM notes ORDER BY id LIMIT 1", []).first?.first as? String
    }
}
