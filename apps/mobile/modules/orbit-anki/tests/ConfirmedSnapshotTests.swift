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
        // Even a caller skipping the JS checks cannot publish or replay a
        // staged profile before the relay confirms its exact checkpoint.
        let pairing = OrbitPairing.shared
        let unverified = try await pairing.prepare(fork, at: target)
        await #expect(throws: OrbitError.self) { _ = try await pairing.recovery(unverified.id, .pending) }
        await #expect(throws: OrbitError.self) {
            _ = try await pairing.request(unverified.id, headers: [:], body: #"{"cursor":0,"packets":[]}"#)
        }
        await #expect(throws: OrbitError.self) { try await pairing.finish(unverified.id, publish: true) }
        #expect(!files.fileExists(atPath: target.path))
        #expect(!files.fileExists(atPath: root.appending(path: ".orbit-install").path))
        do {
            try await ExpoClientFixture.install(fork, at: target)
            Issue.record("Installed a snapshot from a different history")
        } catch let error as OrbitError {
            #expect(error.localizedDescription.contains("different sync history"))
        }
        #expect(!files.fileExists(atPath: target.path))

        let (invite, _) = try await URLSession.shared.data(from: url.appending(path: "confirmed"))
        try await ExpoClientFixture.install(invite, at: target)
        let id = try String(contentsOf: target.appending(path: "orbit-account"), encoding: .utf8)
        defer { LinkKeychain.remove(id) }
        let phone = Collection(folder: target, requiresPairing: true)
        // The verification read sees position two but cannot commit it.
        // Position one must be usable immediately, without any sync step.
        #expect(try await phone.savedGrades() == [4])
        let page = try await ExpoClientFixture(phone).collection()
        #expect(page.cursor == 2 && page.pending == 0)
        #expect(try await phone.savedGrades() == [4, 4])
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
        #expect(try await reopened.savedGrades() == [4, 4, 4])
        _ = try await reopened.orbitPause(true)
        try await reopened.closeShelfForRestart()
        let image = target.appending(path: "collection.media/local.png")
        try Data("offline".utf8).write(to: image)
        // The replacement must submit the offline grade once and preserve
        // the user's background pause and files that have not been scanned.
        let (replacement, _) = try await URLSession.shared.data(from: url.appending(path: "rebuild"))
        try await ExpoClientFixture.install(replacement, at: target, mode: .rebuild)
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
        #expect(try await recovered.savedGrades() == [4, 4, 4])
        #expect(try await recovered.attachmentCount() == 1)
        _ = try await recovered.orbitPause(false)
        let saved = try await ExpoClientFixture(recovered).collection()
        #expect(saved.cursor == 4 && saved.pending == 0)
        for _ in 0 ..< 10 {
            let transfer = try await ExpoClientFixture(recovered).media()
            if !transfer.more && transfer.pending == 0 { break }
        }
        #expect(try await recovered.attachmentCount() == 0)
        try await recovered.closeShelfForRestart()
    }
}
