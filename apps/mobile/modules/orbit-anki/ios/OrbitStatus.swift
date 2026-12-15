// These are local reads. The Rust owner checks its durable outbox and
// received IDs on the same connection as replay. JavaScript decides
// whether to wait for another page. The actor never waits for a relay
// response while answering a status request.

import Foundation

extension Collection {
    private func readOrbitStatus(_ request: Object) throws -> String {
        try openIfNeeded()
        guard orbitLink != nil else { return "null" }
        let result = try call("OrbitSync", request)
        return String(decoding: try JSONSerialization.data(withJSONObject: result), as: UTF8.self)
    }

    func orbitLocalStatus() throws -> String {
        try readOrbitStatus(["action": "status"])
    }

    func orbitUploadStatus(_ id: String) throws -> String {
        try readOrbitStatus(["action": "uploadStatus", "operationId": id])
    }
}
