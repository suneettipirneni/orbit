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

    private func engine() throws -> Backend {
        if let backend { return backend }
        let handle = try Backend()
        backend = handle
        return handle
    }

    private func transfer(_ link: OrbitLink, _ work: Object) throws -> Data {
        var input = work
        input["directory"] = folder.appending(path: "collection.media").path
        input["key"] = link.key
        return try engine().data("OrbitMedia", input)
    }

    func localStatus(owner: Collection) async throws -> String {
        guard let link = try await owner.attachmentLink(for: folder) else { return "null" }
        let saved = try await owner.attachmentCount()
        return String(decoding: try transfer(link, ["action": "status", "saved": saved]), as: UTF8.self)
    }

    func journal(_ payload: String, owner: Collection) async throws -> String {
        var input: Object = ["action": "mediaJournal", "payload": payload,
                             "folder": folder.path, "review": review.withLock { $0 }]
        input["key"] = try await owner.attachmentLink(for: folder)?.key
        return String(decoding: try engine().data("OrbitProfile", input), as: UTF8.self)
    }

    private func linked(_ owner: Collection) async throws -> OrbitLink {
        guard let link = try await owner.attachmentLink(for: folder) else { throw OrbitError("No paired collection.") }
        return link
    }

    func exportConflict(cursor: Int, digest: String, owner: Collection) async throws -> URL {
        struct Export: Decodable { let path: String }
        let result = try transfer(await linked(owner), [
            "action": "exportConflict", "cursor": cursor, "digest": digest, "cache": URL.cachesDirectory.path
        ])
        return URL(fileURLWithPath: try JSONDecoder().decode(Export.self, from: result).path)
    }

    func plan(owner: Collection) async throws -> String {
        struct Staged: Decodable { let ids: [String]; let plan: String }
        let link = try await linked(owner)
        guard try await !owner.transfersPaused() else { throw OrbitError("Transfers paused.") }
        let texts = review.withLock { $0 }
        let batch = try await owner.savedAttachments(review: texts)
        let staged = try JSONDecoder().decode(Staged.self, from: transfer(link, [
            "action": "planJobs", "batch": batch, "review": texts
        ]))
        if !staged.ids.isEmpty { try await owner.finishAttachments(staged.ids) }
        return staged.plan
    }

    func seed(owner: Collection, id: String, bytes: Data?) async throws -> String {
        let link = try await linked(owner)
        guard OrbitLink.validID(id), let key = link.seedKey else { throw OrbitError("Invalid seed.") }
        if let bytes {
            guard (29...8 * 1024 * 1024).contains(bytes.count), try await !owner.transfersPaused() else {
                throw OrbitError("Cannot install attachment.")
            }
            try bytes.write(to: folder.appending(path: "orbit-media/seed.chunk"), options: .atomic)
        }
        return String(decoding: try transfer(link, ["action": bytes == nil ? "seedFailed" : "seedChunk", "id": id, "secret": key]), as: UTF8.self)
    }
}
