import Foundation
import Testing
@testable import OrbitAnki

struct RotationTests {
    @Test(.enabled(if: ProcessInfo.processInfo.environment["ORBIT_TEST_SEED"] != nil))
    func rotateAfterOfflineGrade() async throws {
        let path = try #require(ProcessInfo.processInfo.environment["ORBIT_TEST_SEED"])
        let url = try #require(URL(string: path))
        try #require(url.host == "127.0.0.1")
        let files = FileManager.default
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? files.removeItem(at: root) }
        let target = root.appending(path: "Replica")
        let (first, _) = try await URLSession.shared.data(from: url.appending(path: "original"))
        try await OrbitPairing.shared.install(first, at: target)
        let account = target.appending(path: "orbit-account")
        let oldID = try String(contentsOf: account, encoding: .utf8)
        defer { LinkKeychain.remove(oldID) }
        let phone = Collection(folder: target, requiresPairing: true)
        let turn = try #require(try await phone.next("1"))
        try await phone.grade(turn.id, .easy)
        let packet = try await phone.firstChange()
        try await phone.closeShelfForRestart()
        // A queued grade blocks the switch before consuming any grant.
        await #expect(throws: OrbitError.self) {
            try await OrbitPairing.shared.install(first, at: target, rotating: true)
        }
        let reopened = Collection(folder: target, requiresPairing: true)
        #expect(try await reopened.firstChange().id == packet.id)
        let result = try #require(try await reopened.syncOrbit(wait: false))
        #expect(result.pending == 0 && result.cursor == 1)
        try await reopened.closeShelfForRestart()

        // A file created between scans is also unpublished work. The
        // preflight seals it locally and leaves it ready for normal sync.
        let file = "collection.media/from-phone.txt"
        try Data("answer".utf8).write(to: target.appending(path: file))
        await #expect(throws: OrbitError.self) {
            try await OrbitPairing.shared.install(first, at: target, rotating: true)
        }
        let sending = Collection(folder: target, requiresPairing: true)
        let sentMedia = try #require(try await sending.transfers.step(wait: false, owner: sending))
        #expect(sentMedia.pending == 0 && sentMedia.cursor == 1)
        #expect(try await sending.orbitPause(true) == true)
        try await sending.closeShelfForRestart()

        var request = URLRequest(url: url.appending(path: "rotate"))
        request.httpMethod = "POST"
        let (second, response) = try await URLSession.shared.data(for: request)
        try #require((response as? HTTPURLResponse)?.statusCode == 200)
        // Use the real encrypted manifest and simulate a fork with
        // identical cursors but a different final attachment receipt.
        let invite = try JSONDecoder().decode(OrbitInvite.self, from: second)
        let (device, _) = try await invite.claim(at: target)
        let (manifest, _) = try await SnapshotDownload(invite: device, cache: root).manifestAndLink()
        let history = try await Collection(folder: target, requiresPairing: true).rotationHistory()
        let fork = try RotationHistory.Receipt(["cursor": 1, "checkpoint": String(repeating: "0", count: 64)],
                                               ["cursor": 1, "pending": 0, "conflicts": 0])
        let other = RotationHistory(paused: true, key: history.key, collection: history.collection, media: fork)
        #expect(throws: OrbitError.self) { try other.verify(manifest) }
        try await OrbitPairing.shared.install(second, at: target, rotating: true)
        let newID = try String(contentsOf: account, encoding: .utf8)
        defer { LinkKeychain.remove(newID) }
        #expect(newID != oldID)
        let archives = try files.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)
            .filter { $0.lastPathComponent.hasPrefix("Orbit Archive ") }
        let archive = try #require(archives.first)
        #expect(archives.count == 1)
        #expect(try OrbitLink.read(archive)?.key != OrbitLink.read(target)?.key)
        let previous = Collection(folder: archive, requiresPairing: true)
        #expect(try await previous.detail(turn.cardID).history.count == 1)
        let active = Collection(folder: target, requiresPairing: true)
        #expect(try await active.detail(turn.cardID).history.count == 1)
        #expect(try Data(contentsOf: target.appending(path: file)) == Data("answer".utf8))
        #expect(try await active.orbitPause(nil) == true)
        #expect(try await active.orbitPause(false) == false)
        _ = try await active.saveDeck("Rotated")
        let sent = try #require(try await active.syncOrbit(wait: false))
        #expect(sent.cursor == 1 && sent.pending == 0 && sent.conflicts == 0)
    }
}
