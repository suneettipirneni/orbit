import Foundation
import Testing
@testable import OrbitAnki

struct ConfirmedSnapshotTests {
    @Test(.enabled(if: ProcessInfo.processInfo.environment["ORBIT_TEST_SEED"] != nil))
    func checkPrefixBeforeInstallingAndResumeAfterRestart() async throws {
        let path = try #require(ProcessInfo.processInfo.environment["ORBIT_TEST_SEED"])
        let url = try #require(URL(string: path))
        try #require(url.host == "127.0.0.1")
        let files = FileManager.default
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? files.removeItem(at: root) }
        let target = root.appending(path: "Replica")
        let (fork, _) = try await URLSession.shared.data(from: url.appending(path: "fork"))
        do {
            try await OrbitPairing.shared.install(fork, at: target)
            Issue.record("Installed a snapshot from a different history")
        } catch let error as OrbitError {
            #expect(error.localizedDescription.contains("different sync history"))
        }
        #expect(!files.fileExists(atPath: target.path))

        let (invite, _) = try await URLSession.shared.data(from: url.appending(path: "confirmed"))
        try await OrbitPairing.shared.install(invite, at: target)
        let id = try String(contentsOf: target.appending(path: "orbit-account"), encoding: .utf8)
        defer { LinkKeychain.remove(id) }
        let phone = Collection(folder: target, requiresPairing: true)
        // The verification read sees position two but cannot commit it.
        // Position one must be usable immediately, without any sync step.
        #expect(try await phone.snapshotReviews() == [4])
        let page = try #require(try await phone.syncOrbit(wait: false))
        #expect(page.cursor == 2 && page.pending == 0)
        #expect(try await phone.snapshotReviews() == [4, 4])
        let turn = try #require(try await phone.next("1"))
        try await phone.grade(turn.id, .easy)
        try await phone.closeShelfForRestart()
        let reopened = Collection(folder: target, requiresPairing: true)
        #expect(try await reopened.snapshotReviews() == [4, 4, 4])
        let saved = try #require(try await reopened.syncOrbit(wait: false))
        #expect(saved.cursor == 3 && saved.pending == 0)
        try await reopened.closeShelfForRestart()
    }
}

extension Collection {
    fileprivate func snapshotReviews() throws -> [Int] {
        try rows("SELECT ease FROM revlog ORDER BY id", []).compactMap { $0.first as? Int }
    }
}
