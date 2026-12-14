import Foundation
import Testing
@testable import OrbitAnki

struct RelayTests {
    @Test(.enabled(if: ProcessInfo.processInfo.environment["ORBIT_TEST_SEED"] != nil))
    func roundTripToMac() async throws {
        let endpoint = try #require(ProcessInfo.processInfo.environment["ORBIT_TEST_SEED"])
        let url = try #require(URL(string: endpoint))
        try #require(url.host == "127.0.0.1")
        let (bytes, _) = try await URLSession.shared.data(from: url)
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let target = root.appending(path: "Replica")
        try await OrbitPairing.shared.install(bytes, at: target)
        let id = try String(contentsOf: target.appending(path: "orbit-account"), encoding: .utf8)
        defer { LinkKeychain.remove(id) }
        #expect(!FileManager.default.fileExists(atPath: target.appending(path: "orbit-sync.json").path))
        let media = try Data(contentsOf: target.appending(path: "collection.media/moon.png"))
        #expect(media == Data(repeating: 7, count: 1024 * 1024 + 42))
        await #expect(throws: OrbitError.self) { try await OrbitPairing.shared.install(bytes, at: target) }
        let phone = Collection(folder: target)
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
