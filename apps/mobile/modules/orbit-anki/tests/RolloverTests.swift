import Foundation
import Testing
@testable import OrbitAnki

private extension Collection {
    func burySample() throws -> Int {
        let rows = try rows("SELECT min(id) FROM cards", [])
        let id = try #require(rows.first?.first as? Int)
        try call("BuryOrSuspendCards", ["cardIds": [String(id)], "mode": "BURY_USER"])
        return id
    }

    func queueOfSample(_ id: Int) throws -> Int {
        let rows = try rows("SELECT queue FROM cards WHERE id=?", [id])
        return try #require(rows.first?.first as? Int)
    }

    func openLibraryOnNewDay() throws -> Int {
        // A day far in the future triggers Anki's clock correction.
        // Exercise the same read that builds the library on the phone.
        try call("SetConfigJsonNoUndo", [
            "key": "lastUnburied",
            "valueJson": Data("999999".utf8).base64EncodedString(),
            "undoable": false
        ])
        _ = try decks()
        return try call("OrbitSync", ["action": "status"]).read("pending")
    }
}

extension OrbitSyncTests {
    @Test func dayChangeFromLibraryReachesPeerBeforeNextGrade() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (phone, peer) = try await replicas(at: root)
        let id = try await phone.burySample()
        let bury = try await phone.firstChange()
        for device in [phone, peer] {
            _ = try await device.applyOrbit(1, id: bury.id, body: bury.body, verdict: "accepted")
            #expect(try await device.queueOfSample(id) == -3)
        }

        try #require(try await phone.openLibraryOnNewDay() == 1)
        let restore = try await phone.firstChange()
        for device in [phone, peer] {
            _ = try await device.applyOrbit(2, id: restore.id, body: restore.body, verdict: "accepted")
            #expect(try await device.queueOfSample(id) == 0)
        }
    }
}
