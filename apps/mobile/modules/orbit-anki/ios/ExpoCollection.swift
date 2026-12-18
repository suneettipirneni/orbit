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
        var input: Object = ["action": "pending", "limit": limit]
        input["after"] = after
        let bytes = try data("OrbitSync", input)
        // A later raw SQL write can wake a long poll even if the caller
        // knows nothing about the shared JavaScript session.
        watchOutbox = after == nil && (try? engineHasPending()) == false
        return String(decoding: bytes, as: UTF8.self)
    }

    func applyEntries(_ payload: String) throws -> String {
        try openIfNeeded()
        guard orbitLink != nil,
              let input = try JSONSerialization.jsonObject(with: Data(payload.utf8)) as? Object,
              let action = input["action"] as? String,
              ["beginApply", "continueApply", "applyGroup"].contains(action) else {
            throw OrbitError("Invalid replay request.")
        }
        if action == "applyGroup" {
            let entries: [Object] = try input.read("entries")
            guard (1...16).contains(entries.count) else { throw OrbitError("Invalid sync batch.") }
        }
        return try commitRemote(input)
    }
}
