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
        // The grade and note share a collection queue. The recording
        // waits in a private pack until the separate media worker runs.
        let recording = target.appending(path: "collection.media/offline.wav")
        try Data("offline recording".utf8).write(to: recording)
        var draft = try await phone.detail(turn.cardID).draft
        draft.fields[1] = "Listen [sound:offline.wav]"
        try await phone.save(draft)
        #expect(try await phone.attachmentCount() == 1)
        try await phone.closeShelfForRestart()
        let reopened = Collection(folder: target, requiresPairing: true)
        #expect(try await reopened.snapshotReviews() == [4, 4, 4])
        _ = try await reopened.orbitPause(true)
        try await reopened.closeShelfForRestart()
        let image = target.appending(path: "collection.media/local.png")
        try Data("offline".utf8).write(to: image)
        // The replacement must submit the offline grade once and preserve
        // the user's background pause and files that have not been scanned.
        let (replacement, _) = try await URLSession.shared.data(from: url.appending(path: "rebuild"))
        try await OrbitPairing.shared.install(replacement, at: target, mode: .rebuild)
        let newID = try String(contentsOf: target.appending(path: "orbit-account"), encoding: .utf8)
        defer { LinkKeychain.remove(newID) }
        #expect(newID != id)
        let archive = try #require(try files.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)
            .first { $0.lastPathComponent.hasPrefix("Orbit Archive ") })
        let previous = Collection(folder: archive, requiresPairing: true)
        #expect(try await previous.pendingOperations() == 2)
        try await previous.closeShelfForRestart()
        #expect(try Data(contentsOf: image) == Data("offline".utf8))
        let recovered = Collection(folder: target, requiresPairing: true)
        #expect(try await recovered.orbitPause(nil) == true)
        #expect(try await recovered.snapshotReviews() == [4, 4, 4])
        #expect(try await recovered.attachmentCount() == 1)
        _ = try await recovered.orbitPause(false)
        let saved = try #require(try await recovered.syncOrbit(wait: false))
        #expect(saved.cursor == 4 && saved.pending == 0)
        for _ in 0 ..< 10 {
            let transfer = try #require(try await recovered.transfers.step(wait: false, owner: recovered))
            if !transfer.more && transfer.pending == 0 { break }
        }
        #expect(try await recovered.attachmentCount() == 0)
        try await recovered.closeShelfForRestart()
    }
}

extension Collection {
    fileprivate func pendingOperations() throws -> Int {
        try call("OrbitSync", ["action": "status"]).read("pending")
    }

    fileprivate func snapshotReviews() throws -> [Int] {
        try rows("SELECT ease FROM revlog ORDER BY id", []).compactMap { $0.first as? Int }
    }
}
