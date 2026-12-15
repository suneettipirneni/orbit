import Foundation
import Testing
@testable import OrbitAnki

struct RelayEncodingTests {
    private let id = String(repeating: "1", count: 24)
    private let hex = "000102030405060708090a0b0c0dfeff"
    private let base64 = "AAECAwQFBgcICQoLDA3+/w=="

    @Test func uploadsKeepOriginalIDsAndCanonicalBodies() throws {
        let packet = RelayUpload.Packet(id: id, body: hex)
        for compact in [false, true] {
            let request = RelayUpload(cursor: 8, packets: [packet], wait: false, media: false, encoded: compact)
            let data = try request.data()
            let raw = try #require(try JSONSerialization.jsonObject(with: data) as? Object)
            let rows = try #require(raw["packets"] as? [[String: String]])
            #expect(rows == [["id": id, "body": compact ? base64 : hex]])
            #expect(raw["encoding"] as? String == (compact ? "base64" : nil))
            #expect(raw["protocol"] as? Int == 6)
        }
        #expect(try RelayEncoding.unpack(base64) == hex)
        #expect(throws: OrbitError.self) { try RelayEncoding.unpack(base64, limit: 30) }
        #expect(throws: OrbitError.self) { try RelayEncoding.unpack("AA==\n") }
        #expect(throws: OrbitError.self) { try RelayEncoding.pack("abcd00z1") }
    }

    @Test func checkedPagesKeepTheDigestPairedWithItsPosition() throws {
        let digest = String(repeating: "2", count: 64)
        let read = RelayUpload(cursor: 8, packets: [], wait: true, media: false, encoded: false,
                               checkpoint: digest)
        let raw = try #require(try JSONSerialization.jsonObject(with: read.data()) as? Object)
        #expect(raw["checkpoint"] as? String == digest)
        let idle: Object = ["head": 8, "changes": [Object](),
                            "checkpoints": ["head": digest, "end": digest]]
        let data = try JSONSerialization.data(withJSONObject: idle)
        let page = try RelayPage(data, cursor: 8, media: false, submitted: [:], checkpoint: digest)
        #expect(page.checkpoints?.end == digest)
        #expect(throws: OrbitError.self) {
            try RelayPage(data, cursor: 8, media: false, submitted: [:],
                          checkpoint: String(repeating: "3", count: 64))
        }
    }

    @Test func mediaHistoryGuardsStaySeparateFromCollectionProtocol() throws {
        let saved = String(repeating: "a", count: 64)
        let preview = String(repeating: "b", count: 64)
        let upload = RelayUpload(cursor: 1, packets: [], wait: false, media: true, encoded: false,
                                 checkpoint: saved, receipt: .init(cursor: 8, checkpoint: preview))
        let raw = try #require(try JSONSerialization.jsonObject(with: upload.data()) as? Object)
        #expect(raw["protocol"] == nil && raw["checkpoint"] as? String == saved)
        let proof = try #require(raw["receipt"] as? Object)
        #expect(proof["cursor"] as? Int == 8 && proof["checkpoint"] as? String == preview)
        let state: Object = ["cursor": 1, "pending": 3, "receiving": 1, "seedRemaining": 2, "conflicts": 0]
        let paused = try OrbitProgress.paused(.historyMismatch, state)
        #expect(paused.historyMismatch == true && paused.cursor == 1 && paused.pending == 3)
        #expect(paused.receiving == 1 && paused.seedRemaining == 2 && !paused.changed && !paused.more)
    }

    @Test func protocolMismatchPreservesLocalStatus() throws {
        #expect(RelayUpdate.target(serverVersion: nil) == .server)
        #expect(RelayUpdate.target(serverVersion: "2") == .server)
        #expect(RelayUpdate.target(serverVersion: "3") == .server)
        #expect(RelayUpdate.target(serverVersion: "4") == .server)
        #expect(RelayUpdate.target(serverVersion: "5") == .server)
        #expect(RelayUpdate.target(serverVersion: "7") == .app)
        let progress = OrbitProgress(cursor: 5, changed: false, more: false, pending: 2,
                                     conflicts: 1, updateRequired: .server)
        let raw = try #require(try JSONSerialization.jsonObject(with: JSONEncoder().encode(progress)) as? Object)
        #expect(raw["updateRequired"] as? String == "server")
        #expect(raw["accessDenied"] == nil)
        #expect(raw["pending"] as? Int == 2 && raw["cursor"] as? Int == 5)
    }

    @Test func responseKeepsEchoBytesAndDropsBrokenPreviewOnly() throws {
        let echo: Object = ["id": id, "cursor": 1, "verdict": "conflict", "echo": true]
        let payload: Object = ["id": String(repeating: "2", count: 24), "cursor": 2,
                               "verdict": "accepted", "body": base64]
        let response: Object = ["encoding": "base64", "head": 2, "delta": 1, "changes": [echo, payload]]
        let page = try RelayPage(JSONSerialization.data(withJSONObject: response), cursor: 0,
                                 media: false, submitted: [id: hex])
        #expect(page.encoded && page.changes.map(\.body) == [hex, hex])
        #expect(page.changes.first?.verdict == "conflict")
        let bad: Object = ["id": id, "cursor": 3, "body": "invalid="]
        let media: Object = ["head": 3, "encoding": "base64", "changes": [payload], "preview": [bad]]
        let result = try RelayPage(JSONSerialization.data(withJSONObject: media), cursor: 1,
                                   media: true, submitted: [:])
        #expect(result.changes.first?.body == hex && result.preview.isEmpty)
    }
}
