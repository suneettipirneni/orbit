// Collection position 42 and media position 42 describe unrelated work.
// A note can already show up in study while its recording is downloading.
// The media actor applies chunks independently and reports completed files
// so the UI can refresh just the cards that reference them. Keep the
// collection actor available for answering even during a large download.

import Foundation
import os

// A separate actor and Rust backend keep disk scans and long polls out of
// Collection. The two streams share credentials but never share cursors.
actor OrbitMedia {
    private let folder: URL
    private var backend: Backend?
    private var idle: Task<(Data, URLResponse), Error>?
    private var running = false
    private var encoded = false
    // Never wait for the media actor's directory scan from a study turn.
    private nonisolated let review = OSAllocatedUnfairLock(initialState: [String]())

    init(folder: URL) { self.folder = folder }

    func wake() { idle?.cancel() }

    nonisolated func prioritize(_ texts: [String]) {
        let changed = review.withLock { current in
            guard current != texts else { return false }
            current = texts
            return true
        }
        if changed { Task { await wake() } }
    }

    private func command(_ link: OrbitLink, _ action: String, _ input: Object = [:]) throws -> Object {
        let backend = try self.backend ?? Backend()
        self.backend = backend
        var args = input
        args["action"] = action
        args["key"] = link.key
        args["directory"] = folder.appending(path: "collection.media").path
        let data = try backend.data("OrbitMedia", args)
        guard let response = try JSONSerialization.jsonObject(with: data) as? Object else {
            throw OrbitError("Invalid media response.")
        }
        return response
    }

    // Hydrate the attachment count from disk even when the first request
    // stalls or the device reopens in airplane mode.
    func localStatus(owner: Collection) async throws -> String {
        guard let link = try await owner.attachmentLink(for: folder) else { return "null" }
        let state = try await status(link, owner: owner)
        let bytes = try JSONSerialization.data(withJSONObject: state)
        return String(decoding: bytes, as: UTF8.self)
    }

    // Both operations are local reads. A paused relay or a missing
    // network must never prevent access to a saved recording.
    func conflictPage(before: Int?, name: String? = nil, owner: Collection) async throws -> String {
        guard let link = try await owner.attachmentLink(for: folder) else {
            return #"{"entries":[],"next":null}"#
        }
        var input: Object = [:]
        if let before { input["before"] = before }
        if let name { input["name"] = name }
        let page = try command(link, "conflictPage", input)
        return String(decoding: try JSONSerialization.data(withJSONObject: page), as: UTF8.self)
    }

    // Keep file I/O on the existing media actor. The editor receives
    // only a flat filename. The later note save still checks its revision.
    func recoverConflict(cursor: Int, name: String, digest: String, owner: Collection) async throws -> String {
        guard let link = try await owner.attachmentLink(for: folder) else {
            throw OrbitError("Reopen the paired collection.")
        }
        return try command(link, "recoverConflict", [
            "cursor": cursor, "digest": digest, "name": name
        ]).read("name")
    }

    func exportConflict(cursor: Int, digest: String, owner: Collection) async throws -> URL {
        guard let link = try await owner.attachmentLink(for: folder) else {
            throw OrbitError("Reopen the paired collection.")
        }
        // Expo can share and then remove this disposable copy. The
        // private archive path and pairing key stay with the actor.
        let path: String = try command(link, "exportConflict", [
            "cursor": cursor, "digest": digest, "cache": URL.cachesDirectory.path
        ]).read("path")
        return URL(fileURLWithPath: path)
    }

    // Both recovery and rotation must inspect the original journal
    // before the first native command can create a fresh one.
    static func checkJournal(in folder: URL) throws {
        let journal = folder.appending(path: "orbit-media")
        let files = FileManager.default
        // Before the first scan, a seed inventory may be all we have.
        // After initialization it can never reconstruct an unsent upload.
        let initialized = files.fileExists(atPath: journal.appending(path: "journal.initialized").path)
        let state = try? journal.appending(path: "state.sqlite")
            .resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        if state == nil && !initialized {
            let seed = try? journal.appending(path: "seed.json").resourceValues(forKeys: [.isRegularFileKey])
            guard seed?.isRegularFile == true else { throw OrbitError("Missing initial attachment inventory.") }
        } else if state?.isRegularFile != true || (state?.fileSize ?? 0) == 0 {
            throw OrbitError("Restore the original attachment journal first.")
        }
    }

    // Rust checks the journal identity and last receipt before allowing
    // any transfer. An offline queue can be nonempty during recovery.
    func verifyJournal(_ link: OrbitLink) throws {
        _ = try command(link, "status")
    }

    // The manual inventory scans for edits the idle worker may not
    // have seen before shutdown. It never sends anything to the relay.
    func rotationReceipt(_ link: OrbitLink) throws -> RotationHistory.Receipt {
        let page = try command(link, "pending")
        let state = try command(link, "status")
        guard state["receiving"] as? Int == 0, state["seedRemaining"] == nil else {
            throw OrbitError("Finish downloading attachments before switching keys.")
        }
        return try RotationHistory.Receipt(page, state)
    }

    func verifySeed(_ link: OrbitLink, count: Int) throws {
        let state = try command(link, "status")
        guard state["seedRemaining"] as? Int == count else {
            throw OrbitError("Couldn’t prepare the attachment queue.")
        }
    }

    private func status(_ link: OrbitLink, owner: Collection) async throws -> Object {
        let saved = try await owner.attachmentCount()
        var state = try command(link, "status")
        let chunks: Int = try state.read("pending")
        state["pending"] = saved + chunks
        return state
    }

    private func stage(_ link: OrbitLink, owner: Collection) async throws -> Bool {
        let saved = try await owner.savedAttachments(review: review.withLock { $0 })
        guard saved.pending > 0 else { return false }
        // The journal commits encrypted packets and receipts together.
        // Replaying this batch on restart is safe if the second write fails.
        let jobs = try JSONSerialization.jsonObject(with: saved.jobs)
        let ids: [String] = try command(link, "stage", ["jobs": jobs]).read("ids")
        try await owner.finishAttachments(ids)
        return saved.pending > ids.count
    }

    func step(wait: Bool, owner: Collection) async throws -> OrbitProgress? {
        guard let link = try await owner.attachmentLink(for: folder) else { return nil }
        guard !running else { throw OrbitError("Media exchange in progress.") }
        running = true
        defer { running = false }
        let moreJobs = try await stage(link, owner: owner)
        guard try await !owner.transfersPaused() else { throw OrbitError("Transfers paused.") }
        let pending = try command(link, "plan", ["review": review.withLock { $0 }, "deferScan": moreJobs])
        // A recovered install can finish in airplane mode. Report it to
        // the visible card now, without advancing the last network sync.
        if let installed = pending["installed"] as? [String] {
            return try await progress(link, owner: owner, changed: Set(installed), more: true,
                                      invalidPacket: nil, interrupted: true)
        }
        let seed = pending["seed"] as? String
        let accepted = encoded
        encoded = false
        // The user might have seen a preview before quitting. Its receipt
        // lives beside the file until ordered replay catches up, so even
        // the first request after a restart must check both positions.
        let receipt: RelayUpload.Receipt?
        if pending["receipt"] != nil {
            let proof: Object = try pending.read("receipt")
            receipt = try RelayUpload.Receipt(cursor: proof.read("cursor"), checkpoint: proof.read("checkpoint"))
        } else {
            receipt = nil
        }
        let exchange = try RelayExchange(link: link, pending: pending, wait: wait && seed == nil && !moreJobs,
                                         media: true, encoded: accepted, receipt: receipt)
        if exchange.polling { idle = exchange.task }
        defer { idle = nil }
        let response: RelayPage?
        do { response = try await exchange.page() }
        catch let error as RelayError { return try await .paused(error, status(link, owner: owner)) }
        idle = nil
        if let response { encoded = response.encoded }
        return try await replay(response, after: exchange.cursor, link: link, owner: owner,
                                scanning: pending["scanning"] as? Bool == true, seed: seed)
    }

    // The HTTP response is already decoded. Each row still needs the
    // collection key to prove its contents. Stop at the first failure.
    //
    //   41 picture installed   -> tell React it can show the picture
    //   42 audio unreadable    -> tell React why downloads paused
    //   43 replacement         -> do not apply or preview it yet
    //
    // Throwing away the whole page would hide the picture that the
    // journal already saved. Requesting 43 next would lose the audio.
    func replay(_ response: RelayPage?, after start: Int, link: OrbitLink, owner: Collection,
                scanning: Bool, seed: String?) async throws -> OrbitProgress {
        var cursor = start
        var changed = Set<String>()
        var more = true
        var invalidPacket: Int?
        if let page = response {
            for row in page.changes {
                do {
                    try Task.checkCancellation()
                    let result = try command(link, "apply", [
                        "cursor": row.cursor, "packet": ["id": row.id, "body": row.body]
                    ])
                    if result["invalidPacket"] as? Bool == true {
                        invalidPacket = row.cursor
                        break
                    }
                    let keys: [String] = try result.read("changed")
                    changed.formUnion(keys)
                    cursor = row.cursor
                } catch where cursor > start {
                    // Give React the files already installed. The next
                    // request retries this row first. If it still fails,
                    // let the error reach the shared scheduler for backoff.
                    break
                }
                await Task.yield()
            }
            // Leave speculative files alone after a partial write. The
            // journal may be repairing an earlier row, so compare against
            // this page's last position instead of the global saved cursor.
            let complete = cursor == (page.changes.last?.cursor ?? start)
            if complete, !Task.isCancelled, !page.preview.isEmpty, let headCheckpoint = page.checkpoints?.head {
                let entries: [Object] = page.preview.map { ["cursor": $0.cursor, "id": $0.id, "body": $0.body] }
                if let early = try? command(link, "preview", [
                    "head": page.head, "checkpoint": headCheckpoint, "entries": entries, "review": review.withLock { $0 }
                ]), let keys = early["changed"] as? [String] {
                    changed.formUnion(keys)
                }
            }
            // Apply replacements and deletions before filling a missing
            // file from the original snapshot. Fetch one bounded chunk.
            if let id = seed, page.changes.isEmpty, changed.isEmpty, try await !owner.transfersPaused() {
                do {
                    try await InitialAttachment.fetch(id, inline: page.initial, link: link, folder: folder)
                    let keys: [String] = try command(link, "seedChunk", [
                        "id": id, "secret": link.seedKey ?? ""
                    ]).read("changed")
                    changed.formUnion(keys)
                } catch let error as RelayError {
                    return try await .paused(error, status(link, owner: owner))
                } catch {
                    if !Task.isCancelled { _ = try? command(link, "seedFailed", ["id": id]) }
                    throw error
                }
            }
            more = cursor < page.head || scanning
        }
        return try await progress(link, owner: owner, changed: changed, more: more,
                                  invalidPacket: invalidPacket, interrupted: response == nil)
    }

    private func progress(_ link: OrbitLink, owner: Collection, changed: Set<String>, more: Bool,
                          invalidPacket: Int?, interrupted: Bool) async throws -> OrbitProgress {
        let state = try await status(link, owner: owner)
        let remaining = state["seedRemaining"] as? Int
        // Pending initial files cannot bypass the ordered log. One
        // of the unreadable changes might replace or delete such a file.
        let continueNow = invalidPacket == nil && (more || (remaining ?? 0) > 0)
        // During attachment repair the request may revisit an older row.
        // Show the committed position to subscribers even while the download
        // reads earlier pieces to replace a missing temporary file.
        return OrbitProgress(cursor: try state.read("cursor"), changed: !changed.isEmpty, more: continueNow, pending: try state.read("pending"),
                             conflicts: try state.read("conflicts"), receiving: try state.read("receiving"), seedRemaining: remaining,
                             keys: changed.isEmpty ? [] : ["media"] + changed.sorted(),
                             invalidPacket: invalidPacket, interrupted: interrupted ? true : nil)
    }
}
