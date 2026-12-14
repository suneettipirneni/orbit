// The person comparing answers might leave the dialog open while a peer
// studies the card again. Pass the version shown in that dialog back with
// the choice. Rust recreates the comparison against the current database
// before writing anything. A stale answer should prompt another comparison
// instead of silently replacing newer progress.

import Foundation

extension Collection {
    // Keep the Rust comparison and version check on the collection actor.
    // Only the display model crosses the bridge. Never expose the key.
    private func encoded(_ result: Object) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: result), as: UTF8.self)
    }

    func orbitLocalStatus() throws -> String {
        try openIfNeeded()
        guard orbitLink != nil else { return "null" }
        return try encoded(call("OrbitSync", ["action": "status"]))
    }

    func orbitConflictPage(_ before: Int?) throws -> String {
        try openIfNeeded()
        guard orbitLink != nil else { throw OrbitError("No paired collection.") }
        var input: Object = ["action": "inspectConflicts"]
        if let before { input["before"] = before }
        return try encoded(call("OrbitSync", input))
    }

    func orbitResolveConflict(_ id: String, _ version: String, _ choice: String) throws -> String {
        try openIfNeeded()
        guard orbitLink != nil else { throw OrbitError("No paired collection.") }
        let result = try call("OrbitSync", [
            "action": "resolveConflict", "id": id, "version": version, "choice": choice
        ])
        let changed: [String] = try result.read("changed")
        if !changed.isEmpty {
            invalidateRemoteChanges(changed)
            widgetsChanged()
        }
        idleRequest?.cancel()
        return try encoded(result)
    }
}
