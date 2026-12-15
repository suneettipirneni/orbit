import Foundation
import Testing
@testable import OrbitAnki

private extension Collection {
    func renameDefaultPreset(_ name: String) throws {
        let view = try call("GetDeckConfigsForUpdate", ["did": "1"])
        let entries: [Object] = try view.read("allConfig")
        let first = try #require(entries.first)
        var config: Object = try first.read("config")
        config["name"] = name
        try call("UpdateDeckConfigs", ["targetDeckId": "1", "configs": [config]])
    }

    func presetConflictCount() throws -> Int {
        try call("OrbitSync", ["action": "status"]).read("conflicts")
    }

    func defaultPresetName() throws -> String {
        let result = try rows("SELECT name FROM deck_config WHERE id=1", [])
        return try #require(result.first?.first as? String)
    }
}

extension OrbitSyncTests {
    // Only the local edit is visible until the ordered rejection arrives.
    // Restart in between, then confirm the shared Rust reader publishes
    // the accepted preset and keeps the alternative for comparison.
    @Test func presetRenameAcrossRestart() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (phone, peer) = try await replicas(at: root)
        try await phone.renameDefaultPreset("On the go")
        try await peer.renameDefaultPreset("At home")
        let winner = try await peer.firstChange()
        let late = try await phone.firstChange()
        _ = try await phone.applyOrbit(1, id: winner.id, body: winner.body, verdict: "accepted")
        try await phone.closeShelfForRestart()
        let reopened = Collection(folder: root.appending(path: "A"), requiresPairing: true)
        #expect(try await reopened.defaultPresetName() == "On the go")
        _ = try await reopened.applyOrbit(2, id: late.id, body: late.body, verdict: "conflict")
        #expect(try await reopened.defaultPresetName() == "At home")
        #expect(try await reopened.presetConflictCount() == 1)
    }
}
