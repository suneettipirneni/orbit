import Foundation
import os

// A separate actor and Rust backend keep disk scans and long polls out of
// Collection. The two streams share credentials but never share cursors.
actor OrbitMedia {
    private let folder: URL
    private var backend: Backend?
    private var idle: Task<(Data, URLResponse), Error>?
    private var running = false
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

    func step(wait: Bool) async throws -> OrbitProgress? {
        guard let link = try OrbitLink.read(folder) else { return nil }
        guard !running else { throw OrbitError("Media exchange in progress.") }
        running = true
        defer { running = false }
        let pending = try command(link, "plan", ["review": review.withLock { $0 }])
        let exchange = try RelayExchange(link: link, pending: pending, wait: wait, media: true)
        if exchange.polling { idle = exchange.task }
        defer { idle = nil }
        var cursor = exchange.cursor
        var changed = Set<String>()
        var more = true
        let response: RelayPage?
        do { response = try await exchange.page() }
        catch RelayError.accessDenied { return try .denied(command(link, "status")) }
        if let page = response {
            idle = nil
            for row in page.changes {
                try Task.checkCancellation()
                let keys: [String] = try command(link, "apply", [
                    "cursor": row.cursor, "packet": ["id": row.id, "body": row.body]
                ]).read("changed")
                changed.formUnion(keys)
                cursor = row.cursor
                await Task.yield()
            }
            if !page.preview.isEmpty {
                let entries: [Object] = page.preview.map { ["cursor": $0.cursor, "id": $0.id, "body": $0.body] }
                if let early = try? command(link, "preview", [
                    "head": page.head, "entries": entries, "review": review.withLock { $0 }
                ]), let keys = early["changed"] as? [String] {
                    changed.formUnion(keys)
                }
            }
            more = cursor < page.head || pending["scanning"] as? Bool == true
        }
        let state = try command(link, "status")
        return OrbitProgress(cursor: cursor, changed: !changed.isEmpty, more: more, pending: try state.read("pending"),
                             conflicts: try state.read("conflicts"), receiving: try state.read("receiving"),
                             keys: changed.isEmpty ? [] : ["media"] + changed.sorted())
    }
}
