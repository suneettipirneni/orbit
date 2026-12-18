import Foundation

struct InvalidSyncPacket: Error {}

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

    func applyEntries(_ payload: String) async throws -> String {
        try openIfNeeded()
        guard orbitLink != nil,
              let entries = try JSONSerialization.jsonObject(with: Data(payload.utf8)) as? [Object],
              let first = entries.first, entries.count <= 16 else { throw OrbitError("Invalid sync batch.") }
        let revision = reviewRevision
        let applied: Int
        let changed: [String]
        if entries.count == 1 {
            do {
                changed = try await applyEntry(first.read("cursor"), id: first.read("id"),
                                               body: first.read("body"), verdict: first.read("verdict"))
            } catch is InvalidSyncPacket { return #"{"invalidPacket":true}"# }
            applied = 1
        } else {
            let result = try call("OrbitSync", ["action": "applyGroup", "entries": entries])
            applied = try result.read("applied")
            changed = applied > 0 ? try publishEntry(result) : []
        }
        let result: Object = ["applied": applied, "changed": changed, "activeChanged": revision != reviewRevision]
        return String(decoding: try JSONSerialization.data(withJSONObject: result), as: UTF8.self)
    }

    func applyEntry(_ cursor: Int, id: String, body: String, verdict: String) async throws -> [String] {
        var result = try call("OrbitSync", [
            "action": "beginApply", "cursor": cursor, "packet": ["id": id, "body": body], "verdict": verdict
        ])
        // A remote import must give the actor back to review commands.
        // Only the final call publishes keys or advances the durable cursor.
        while result["preparing"] as? Bool == true {
            if result["waiting"] as? Bool == true {
                try await Task.sleep(nanoseconds: 2_000_000)
            } else {
                await Task.yield()
            }
            try Task.checkCancellation()
            result = try call("OrbitSync", ["action": "continueApply", "cursor": cursor, "id": id])
        }
        if result["invalidPacket"] as? Bool == true { throw InvalidSyncPacket() }
        return try publishEntry(result)
    }

    private func publishEntry(_ result: Object) throws -> [String] {
        let keys: [String] = try result.read("changed")
        guard !keys.isEmpty else { return [] }
        invalidateRemoteChanges(keys, queueUnchanged: result["queueUnchanged"] as? Bool == true)
        widgetsChanged()
        return keys
    }
}
