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
        let pending = try call("OrbitSync", ["action": "pending"])
        let exchange = try RelayExchange(link: link, pending: pending, wait: wait)
        var cursor = exchange.cursor
        if exchange.polling { idleRequest = exchange.task }
        defer { idleRequest = nil }
        guard let page = try await exchange.page() else {
            let state = try call("OrbitSync", ["action":"status"])
            return OrbitProgress(cursor: cursor, changed: false, more: true,
                                 pending: try state.read("pending"), conflicts: try state.read("conflicts"))
        }
        idleRequest = nil
        var changed = false
        for row in page.changes {
            try Task.checkCancellation()
            let touched = try applyOrbit(row.cursor, id: row.id, body: row.body)
            changed = changed || touched
            cursor = row.cursor
            await Task.yield()
        }
        let status = try call("OrbitSync", ["action": "status"])
        let count: Int = try status.read("pending")
        return OrbitProgress(cursor: cursor, changed: changed, more: cursor < page.head || count > 0,
                             pending: count, conflicts: try status.read("conflicts"))
    }

    func applyOrbit(_ cursor: Int, id: String, body: String) throws -> Bool {
        let result = try call("OrbitSync", [
            "action": "apply", "cursor": cursor, "packet": ["id": id, "body": body]
        ])
        let keys: [String] = try result.read("changed")
        guard !keys.isEmpty else { return false }
        invalidateRemoteChanges(keys)
        widgetsChanged()
        return true
    }
}
