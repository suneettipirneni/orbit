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
        try await ExpoClientFixture.install(first, at: target)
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
            try await ExpoClientFixture.install(first, at: target, mode: .rotate)
        }
        let reopened = Collection(folder: target, requiresPairing: true)
        #expect(try await reopened.firstChange().id == packet.id)
        let result = try await ExpoClientFixture(reopened).collection()
        #expect(result.pending == 0 && result.cursor == 1)
        try await reopened.closeShelfForRestart()

        // A file created between scans is also unpublished work. The
        // preflight seals it locally and leaves it ready for normal sync.
        let file = "collection.media/from-phone.txt"
        try Data("answer".utf8).write(to: target.appending(path: file))
        await #expect(throws: OrbitError.self) {
            try await ExpoClientFixture.install(first, at: target, mode: .rotate)
        }
        let sending = Collection(folder: target, requiresPairing: true)
        let sentMedia = try await ExpoClientFixture(sending).media()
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
        let endpoint = device.url.deletingLastPathComponent().appending(path: "objects").appending(path: device.manifest)
        let manifest = try await RelaySession.send(endpoint, token: device.token, headers: [:], body: nil)
        try #require(manifest.status == 200)
        try manifest.body.write(to: root.appending(path: device.manifest))
        let core = try Backend()
        let old = try #require(try core.openProfile(in: target, requiresPairing: true))
        let history = try core.data("OrbitProfile", ["action": "rotationHistory", "folder": target.path, "key": old.key])
        _ = try core.data("CloseCollection", [:])
        var other = try #require(try JSONSerialization.jsonObject(with: history) as? Object)
        other["media"] = ["cursor": 1, "checkpoint": String(repeating: "0", count: 64)] as Object
        let download: Object = ["invite": try device.bridgeValue(), "cache": root.path, "previous": other]
        #expect(throws: OrbitError.self) {
            try core.data("OrbitProfile", ["action": "planSnapshot", "download": download, "linkOnly": true])
        }
        try await ExpoClientFixture.install(second, at: target, mode: .rotate)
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
        let sent = try await ExpoClientFixture(active).collection()
        #expect(sent.cursor == 1 && sent.pending == 0 && sent.conflicts == 0)
    }
}
