// Collection position 42 and media position 42 describe unrelated work.
// A note can already show up in study while its recording is downloading.
// The media actor applies chunks independently and reports completed files
// so the UI can refresh just the cards that reference them. Keep the
// collection actor available for answering even during a large download.

import Foundation
import os

// A separate actor and Rust backend keep disk scans off the collection
// actor. The two streams share credentials but never share cursors.
actor OrbitMedia {
    private let folder: URL
    private var backend: Backend?
    private let notify: @Sendable (String) -> Void
    // Never wait for the media actor's directory scan from a study turn.
    private nonisolated let review = OSAllocatedUnfairLock(initialState: [String]())

    init(folder: URL, notify: @escaping @Sendable (String) -> Void = { _ in }) {
        self.folder = folder
        self.notify = notify
    }

    func wake() {
        notify("onMediaWake")
    }

    nonisolated func prioritize(_ texts: [String]) {
        let changed = review.withLock { current in
            guard current != texts else { return false }
            current = texts
            return true
        }
        if changed { Task { await wake() } }
    }

    private func data(_ link: OrbitLink, _ action: String, _ input: Object) throws -> Data {
        let backend = try self.backend ?? Backend()
        self.backend = backend
        var args = input
        args["action"] = action
        args["key"] = link.key
        args["directory"] = folder.appending(path: "collection.media").path
        return try backend.data("OrbitMedia", args)
    }

    private func command(_ link: OrbitLink, _ action: String, _ input: Object = [:]) throws -> Object {
        let data = try data(link, action, input)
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

    private func linked(_ owner: Collection) async throws -> OrbitLink {
        guard let link = try await owner.attachmentLink(for: folder) else {
            throw OrbitError("No paired collection.")
        }
        return link
    }

    // Keep paths, journal keys and the current review text on this actor.
    // Only the sealed plan and commit results cross into the shared client.
    func plan(owner: Collection) async throws -> String {
        let link = try await linked(owner)
        guard try await !owner.transfersPaused() else { throw OrbitError("Transfers paused.") }
        let jobs = try await stage(link, owner: owner)
        let bytes = try data(link, "plan", ["review": review.withLock { $0 }, "deferScan": jobs])
        return String(decoding: bytes, as: UTF8.self)
    }

    func apply(owner: Collection, cursor: Int, id: String, body: String) async throws -> String {
        let link = try await linked(owner)
        let bytes = try data(link, "apply", ["cursor": cursor, "packet": ["id": id, "body": body]])
        return String(decoding: bytes, as: UTF8.self)
    }

    func preview(owner: Collection, head: Int, entries: String, checkpoint: String) async throws -> String {
        let link = try await linked(owner)
        let rows = try JSONSerialization.jsonObject(with: Data(entries.utf8))
        let bytes = try data(link, "preview", ["head": head, "entries": rows, "checkpoint": checkpoint,
                                              "review": review.withLock { $0 }])
        return String(decoding: bytes, as: UTF8.self)
    }

    func seed(owner: Collection, id: String, bytes: Data?) async throws -> String {
        let link = try await linked(owner)
        guard OrbitLink.validID(id), let key = link.seedKey else { throw OrbitError("Invalid seed.") }
        guard let bytes else {
            _ = try command(link, "seedFailed", ["id": id])
            return "{}"
        }
        guard (29...8 * 1024 * 1024).contains(bytes.count), try await !owner.transfersPaused() else {
            throw OrbitError("Cannot install attachment.")
        }
        try bytes.write(to: folder.appending(path: "orbit-media/seed.chunk"), options: .atomic)
        return String(decoding: try data(link, "seedChunk", ["id": id, "secret": key]), as: UTF8.self)
    }
}
