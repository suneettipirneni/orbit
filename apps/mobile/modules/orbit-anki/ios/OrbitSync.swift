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
        // Retry at the original bound after a failed exchange. A self-hosted
        // server may have been downgraded while this device was offline.
        orbitWindow = 64
        let encoded = orbitEncoded
        orbitEncoded = false
        let exchange = try orbitReadAhead.take(for: pending) ??
            RelayExchange(link: link, pending: pending, wait: wait && orbitPullThrough == 0, encoded: encoded)
        var cursor = exchange.cursor
        if exchange.polling { idleRequest = exchange.task }
        defer { idleRequest = nil }
        let response: RelayPage?
        do { response = try await exchange.page() }
        catch RelayError.accessDenied {
            return try .denied(call("OrbitSync", ["action": "status"]))
        }
        guard let page = response else {
            let state = try call("OrbitSync", ["action":"status"])
            return OrbitProgress(cursor: cursor, changed: false, more: true,
                                 pending: try state.read("pending"), conflicts: try state.read("conflicts"))
        }
        idleRequest = nil
        if page.compact { orbitWindow = 256 }
        orbitEncoded = page.encoded
        if let packets = pending["packets"] as? [Object], !packets.isEmpty {
            orbitPullThrough = page.head
        }
        // Don't start a redundant pull when a grade entered the outbox
        // during the request and the next step can already upload it.
        let end = page.changes.last?.cursor ?? cursor
        if page.compact, end < page.head, !Task.isCancelled {
            let pulling = end < orbitPullThrough
            if pulling || (try? call("OrbitSync", ["action": "status"])["pending"] as? Int) == 0 {
                orbitReadAhead.start(link: link, after: end)
            }
        }
        defer {
            if cursor != end || Task.isCancelled { orbitReadAhead.discard() }
        }
        var changed = false
        var remaining = page.changes[...]
        while !remaining.isEmpty {
            do {
                try Task.checkCancellation()
                let applied = try await applyNext(remaining)
                changed = changed || applied.changed
                remaining = remaining.dropFirst(applied.count)
                cursor += applied.count
                await Task.yield()
            } catch where cursor > exchange.cursor {
                // Publish the committed prefix to React. The next page
                // retries the failed entry first with the same cursor.
                break
            }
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
        return try call("OrbitSync", ["action": "pending", "limit": orbitWindow])
    }

    // Rust may stop at a time boundary or just before a fragmented
    // operation. Yield after each durable prefix so grading stays available.
    private func applyNext(_ rows: ArraySlice<RelayPage.Entry>) async throws -> (count: Int, changed: Bool) {
        guard let first = rows.first, let verdict = first.verdict else {
            throw OrbitError("Missing Orbit server decision.")
        }
        let group = rows.prefix(16).prefix { $0.body.utf8.count <= 4096 }
        if group.count > 1 {
            let entries: [Object] = group.map {
                ["cursor": $0.cursor, "id": $0.id, "body": $0.body, "verdict": $0.verdict ?? ""]
            }
            let result = try call("OrbitSync", ["action": "applyGroup", "entries": entries])
            let applied: Int = try result.read("applied")
            guard (0...group.count).contains(applied) else { throw OrbitError("Invalid applied prefix.") }
            if applied > 0 { return (applied, try publishOrbit(result)) }
        }
        let touched = try await applyOrbit(first.cursor, id: first.id, body: first.body, verdict: verdict)
        return (1, touched)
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
        return try publishOrbit(result)
    }

    private func publishOrbit(_ result: Object) throws -> Bool {
        let keys: [String] = try result.read("changed")
        guard !keys.isEmpty else { return false }
        invalidateRemoteChanges(keys)
        widgetsChanged()
        return true
    }
}
