import Foundation

extension Collection {
    // A single page per call. The actor is free for local commands at every
    // network await. Only ciphertext and a cursor leave the native module.
    func syncOrbit(wait: Bool) async throws -> OrbitProgress? {
        try openIfNeeded()
        guard let link = orbitLink else { return nil }
        guard !exchanging else { throw OrbitError("Sync is in progress.") }
        exchanging = true
        defer { exchanging = false }
        // The server may be many pages ahead of us. After it stores a
        // batch, pull through that checkpoint before uploading again.
        let pending = try nextOrbitPage()
        let exchange = try RelayExchange(link: link, pending: pending, wait: wait && orbitPullThrough == 0)
        var cursor = exchange.cursor
        if exchange.polling { idleRequest = exchange.task }
        defer { idleRequest = nil }
        guard let page = try await exchange.page() else {
            let state = try call("OrbitSync", ["action":"status"])
            return OrbitProgress(cursor: cursor, changed: false, more: true,
                                 pending: try state.read("pending"), conflicts: try state.read("conflicts"))
        }
        idleRequest = nil
        if let packets = pending["packets"] as? [Object], !packets.isEmpty {
            orbitPullThrough = page.head
        }
        var changed = false
        for row in page.changes {
            try Task.checkCancellation()
            guard let verdict = row.verdict else { throw OrbitError("Missing Orbit server decision.") }
            let touched = try await applyOrbit(row.cursor, id: row.id, body: row.body, verdict: verdict)
            changed = changed || touched
            cursor = row.cursor
            await Task.yield()
        }
        let status = try call("OrbitSync", ["action": "status"])
        if cursor >= orbitPullThrough { orbitPullThrough = 0 }
        let count: Int = try status.read("pending")
        return OrbitProgress(cursor: cursor, changed: changed, more: cursor < page.head || count > 0,
                             pending: count, conflicts: try status.read("conflicts"))
    }

    private func nextOrbitPage() throws -> Object {
        if orbitPullThrough > 0 {
            let cursor: Int = try call("OrbitSync", ["action": "status"]).read("cursor")
            if cursor < orbitPullThrough { return ["cursor": cursor, "packets": [Object]()] }
            orbitPullThrough = 0
        }
        return try call("OrbitSync", ["action": "pending"])
    }

    func applyOrbit(_ cursor: Int, id: String, body: String, verdict: String) async throws -> Bool {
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
        let keys: [String] = try result.read("changed")
        guard !keys.isEmpty else { return false }
        invalidateRemoteChanges(keys)
        widgetsChanged()
        return true
    }
}
