import Foundation
import Testing
@testable import OrbitAnki

struct RelayPageTests {
    private let id = String(repeating: "1", count: 24)
    private let body = String(repeating: "a", count: 32)

    private func page(_ rows: [Object], compact: Bool = true, media: Bool = false) throws -> RelayPage {
        var response: Object = ["head": rows.count, "changes": rows]
        if compact { response["delta"] = 1 }
        return try RelayPage(JSONSerialization.data(withJSONObject: response), cursor: 0,
                             media: media, submitted: [id: body])
    }

    @Test func onlyExactSubmissionsMayOmitCiphertext() throws {
        let echo: Object = ["cursor": 1, "id": id, "verdict": "conflict", "echo": true]
        let row = try #require(page([echo]).changes.first)
        #expect(row.body == body && row.verdict == "conflict")
        #expect(throws: OrbitError.self) { try page([echo], compact: false) }
        #expect(throws: OrbitError.self) { try page([echo], media: true) }
        var invalid = echo
        invalid["id"] = String(repeating: "2", count: 24)
        #expect(throws: OrbitError.self) { try page([invalid]) }
        invalid = echo
        invalid["body"] = body
        #expect(throws: OrbitError.self) { try page([invalid]) }
        invalid = echo
        invalid["cursor"] = 2
        #expect(throws: OrbitError.self) { try page([echo, invalid]) }
    }

    @Test func boundsMatchTheNegotiatedPage() throws {
        let rows: [Object] = (1...257).map { index in
            ["cursor": index, "id": String(format: "%024x", index),
             "body": body, "verdict": "accepted"]
        }
        #expect(try page(Array(rows.prefix(256))).changes.count == 256)
        #expect(throws: OrbitError.self) { try page(rows) }
        #expect(try page(Array(rows.prefix(64)), compact: false).changes.count == 64)
        #expect(throws: OrbitError.self) { try page(Array(rows.prefix(65)), compact: false) }
    }
}
