// The phone has three jobs. TypeScript decides when to ask for another
// page. Swift waits for the network and gives other commands a turn. Rust
// owns the database and decides how much of that page is safely committed.
//
//   TypeScript step -> syncOrbit -> read queued changes -> await HTTP
//                                                            |
//   user taps Good -> same actor can save the grade here <---+
//                                                            |
//   update React   <- read local status <- apply in slices <-+
//
// Swift actors can run another command whenever this method suspends.
// That is intentional for grades. The exchanging flag prevents another
// sync call from applying the same page during one of those pauses.

import Foundation

extension Collection {
    // A single page per call. The actor is free for local commands at every
    // network await. The relay sees opaque claims, sealed changes and a cursor.
    func syncOrbit(wait: Bool) async throws -> OrbitProgress? {
        try openIfNeeded()
        guard let link = orbitLink else { return nil }
        guard !exchanging else { throw OrbitError("Sync is in progress.") }
        exchanging = true
        defer { exchanging = false }
        let pending = try call("OrbitSync", orbitUploads.request(limit: orbitWindow))
        // Retry at the original bound after a failed exchange. A self-hosted
        // server may have been downgraded while this device was offline.
        orbitWindow = 64
        let encoded = orbitEncoded
        orbitEncoded = false
        let exchange = try CollectionExchange(link: link, pending: pending, wait: wait, encoded: encoded,
                                              uploads: orbitUploads, ahead: &orbitReadAhead)
        var cursor = exchange.read.cursor
        if exchange.read.polling { idleRequest = exchange.read.task }
        defer { idleRequest = nil }
        let response: RelayPage?
        do { response = try await exchange.page() }
        catch let error as RelayError {
            // Forget only the in-memory shortcuts. If the server has been
            // restored, retry from the local transaction that last committed.
            orbitReadAhead.discard()
            orbitUploads = RelayUploadWindow()
            let state = try call("OrbitSync", ["action": "status"])
            var progress = try OrbitProgress(cursor: state.read("cursor"), changed: false, more: false,
                                             pending: state.read("pending"), conflicts: state.read("conflicts"))
            switch error {
            case .accessDenied: progress.accessDenied = true
            case .historyMismatch: progress.historyMismatch = true
            case .updateRequired(let target): progress.updateRequired = target
            }
            return progress
        }
        guard let page = response else {
            let state = try call("OrbitSync", ["action":"status"])
            return OrbitProgress(cursor: cursor, changed: false, more: true,
                                 pending: try state.read("pending"), conflicts: try state.read("conflicts"), interrupted: true)
        }
        idleRequest = nil
        if page.compact { orbitWindow = 256 }
        orbitEncoded = page.encoded
        orbitUploads.stored(exchange.lastID, through: page)
        // Don't start a redundant pull when a grade entered the outbox
        // during the request and the next step can already upload it.
        let end = page.changes.last?.cursor ?? cursor
        if page.compact, end < page.head, !Task.isCancelled {
            let pulling = end < orbitUploads.head
            if pulling || (try? call("OrbitSync", ["action": "status"])["pending"] as? Int) == 0 {
                orbitReadAhead.start(link: link, after: end, checkpoint: page.checkpoints?.end,
                                     receipt: orbitUploads.receipt(after: end))
            }
        } else if page.compact, end == page.head, !Task.isCancelled, exchange.canPipeline(page),
                  let next = try? call("OrbitSync", orbitUploads.request(limit: orbitWindow)),
                  next["cursor"] as? Int == cursor,
                  let packets = next["packets"] as? [Object], packets.count > 1 {
            orbitReadAhead.start(link: link, after: end, checkpoint: page.checkpoints?.end,
                                 packets: packets, encoded: orbitEncoded)
        }
        defer {
            if cursor != end || Task.isCancelled { orbitReadAhead.discard() }
        }
        let startingReview = reviewRevision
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
            } catch where cursor > exchange.read.cursor {
                // Publish the committed prefix to React. The next page
                // retries the failed entry first with the same cursor.
                break
            }
        }
        let status = try call("OrbitSync", ["action": "status"])
        orbitUploads.applied(through: cursor)
        let count: Int = try status.read("pending")
        return OrbitProgress(cursor: cursor, changed: changed, more: cursor < page.head || count > 0,
                             pending: count, conflicts: try status.read("conflicts"),
                             reviewChanged: reviewRevision != startingReview)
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
        invalidateRemoteChanges(keys, queueUnchanged: result["queueUnchanged"] as? Bool == true)
        widgetsChanged()
        return true
    }
}
