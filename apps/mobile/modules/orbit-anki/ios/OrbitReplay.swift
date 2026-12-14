// One response can contain both useful work and an unreadable change.
// Never report a successful sync just because the HTTP request finished.
//
//   page arrives     41 rename | 42 unreadable | 43 grade
//   saved locally    41        | stop          | do not touch
//   React sees       new name and a warning about 42
//
// This mirrors applyDeltas in the TypeScript client. Keep the information
// needed for recovery small. The bridge needs only the position that
// failed, never the decrypted changes or the collection key.

import Foundation

private struct InvalidSyncPacket: Error {}

extension Collection {
    func replayOrbit(_ page: RelayPage, after start: Int) async throws -> OrbitProgress {
        var cursor = start
        var invalidPacket: Int?
        let end = page.changes.last?.cursor ?? cursor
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
            } catch is InvalidSyncPacket {
                // The relay might already have accepted an upload whose
                // echo lies after the unreadable change. Retry from disk
                // with the original IDs so no grade can be counted twice.
                invalidPacket = cursor + 1
                orbitUploads = RelayUploadWindow()
                break
            } catch where cursor > start {
                // Publish the committed prefix to React. The next page
                // retries the failed entry first with the same cursor.
                break
            }
        }
        let status = try call("OrbitSync", ["action": "status"])
        orbitUploads.applied(through: cursor)
        let count: Int = try status.read("pending")
        return OrbitProgress(cursor: cursor, changed: changed, more: invalidPacket == nil && (cursor < page.head || count > 0),
                             pending: count, conflicts: try status.read("conflicts"),
                             invalidPacket: invalidPacket, reviewChanged: reviewRevision != startingReview)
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
        if result["invalidPacket"] as? Bool == true { throw InvalidSyncPacket() }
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
