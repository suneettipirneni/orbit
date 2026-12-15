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

struct InvalidSyncPacket: Error {}

extension RelayPage {
    // Collection writes can commit a group. Attachment writes install
    // one file chunk at a time. Both return the number of rows Rust
    // saved, and both must stop at exactly the same failure boundary.
    // Stay on the calling actor so its apply closure can use its owner
    // directly, yielding to local work between commits.
    func replay(after start: Int, isolation: isolated (any Actor)? = #isolation,
                apply: (ArraySlice<Entry>) async throws -> Int) async throws -> (cursor: Int, invalidPacket: Int?) {
        var remaining = changes[...]
        var cursor = start
        while let first = remaining.first {
            do {
                try Task.checkCancellation()
                let count = try await apply(remaining)
                guard (1...remaining.count).contains(count) else { throw OrbitError("Invalid applied prefix.") }
                remaining = remaining.dropFirst(count)
                cursor += count
                await Task.yield()
            } catch is InvalidSyncPacket {
                return (cursor, first.cursor)
            } catch where cursor > start {
                // Publish what was saved. If the first row on the next
                // attempt still fails, let the shared client back off.
                break
            }
        }
        return (cursor, nil)
    }
}

extension Collection {
    func replayOrbit(_ page: RelayPage, after start: Int) async throws -> OrbitProgress {
        let startingReview = reviewRevision
        var changed = false
        var cursor = start
        defer {
            if cursor != (page.changes.last?.cursor ?? start) || Task.isCancelled { orbitReadAhead.discard() }
        }
        let saved = try await page.replay(after: start) { rows in
            let applied = try await applyNext(rows)
            changed = changed || applied.changed
            return applied.count
        }
        cursor = saved.cursor
        let invalidPacket = saved.invalidPacket
        // Retry from disk with the original IDs if the echo of an
        // accepted upload could be beyond the unreadable row.
        if invalidPacket != nil { orbitUploads = RelayUploadWindow() }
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
        // A group that committed nothing falls back to a single write.
        // A cancellation during the group must also stop that new write.
        try Task.checkCancellation()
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
