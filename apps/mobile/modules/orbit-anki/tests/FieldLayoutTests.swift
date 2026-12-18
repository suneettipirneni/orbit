import Foundation
import Testing
@testable import OrbitAnki

private extension Collection {
    func editSampleAnswer(_ answer: String) throws {
        let result = try rows("SELECT min(id) FROM notes", [])
        let id = try #require(result.first?.first as? Int)
        var note = try call("GetNote", ["nid": String(id)])
        note["fields"] = ["same", answer]
        try call("UpdateNotes", ["notes": [note]])
    }

    func sampleFieldNames() throws -> [String] {
        try rows("""
            SELECT name FROM fields WHERE ntid=(SELECT mid FROM notes ORDER BY id LIMIT 1)
            ORDER BY ord
            """, []).compactMap { $0.first as? String }
    }

    func swapSampleFields() throws {
        let result = try rows("SELECT mid FROM notes ORDER BY id LIMIT 1", [])
        let id = try #require(result.first?.first as? Int)
        var model = try call("GetNotetype", ["ntid": String(id)])
        let fields: [Object] = try model.read("fields")
        model["fields"] = Array(fields.reversed())
        try call("UpdateNotetype", model)
    }
}

extension OrbitSyncTests {
    // A crash can happen after the server orders a swap but before this
    // phone receives its own rejection. Verify the order on disk at both
    // positions. The Rust engine owns the decision and the held rows.
    @Test func fieldLayoutStaysConsistentAcrossRestart() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (phone, peer) = try await replicas(at: root)
        try await peer.editSampleAnswer("same")
        let seed = try await peer.firstChange()
        for device in [phone, peer] {
            _ = try await device.applyOrbit(1, id: seed.id, body: seed.body, verdict: "accepted")
        }
        let names = try await phone.sampleFieldNames()
        try #require(names.count == 2)
        try await peer.swapSampleFields()
        try await phone.editSampleAnswer("offline answer")
        let swap = try await peer.firstChange()
        let edit = try await phone.firstChange()
        _ = try await phone.applyOrbit(2, id: swap.id, body: swap.body, verdict: "accepted")
        try await phone.closeShelfForRestart()
        let reopened = Collection(folder: root.appending(path: "A"), requiresPairing: true)
        #expect(try await reopened.sampleFieldNames() == names)
        _ = try await reopened.applyOrbit(3, id: edit.id, body: edit.body, verdict: "conflict")
        #expect(try await reopened.sampleFieldNames() == Array(names.reversed()))
    }
}
