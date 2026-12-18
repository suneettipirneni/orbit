import Foundation

extension Collection {
    func orbitLocalStatus() throws -> String {
        try openIfNeeded()
        guard orbitLink != nil else { return "null" }
        return String(decoding: try data("OrbitSync", ["action": "status"]), as: UTF8.self)
    }

    func pendingPage(_ limit: Int, after: String?) throws -> String {
        try openIfNeeded()
        guard orbitLink != nil, try !transfersPaused() else { throw OrbitError("Sync unavailable.") }
        var input: Object = ["action": "pending", "limit": limit, "watchOutbox": true]
        input["after"] = after
        return String(decoding: try data("OrbitSync", input), as: UTF8.self)
    }

    func applyEntries(_ payload: String) throws -> String {
        try openIfNeeded()
        guard orbitLink != nil else { throw OrbitError("Invalid replay request.") }
        return try commitRemote(["action": "replay", "payload": payload])
    }
}
