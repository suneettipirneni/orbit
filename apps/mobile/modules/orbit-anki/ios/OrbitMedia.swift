import Foundation

// A separate actor and Rust backend keep disk scans and long polls out of
// Collection. The two streams share credentials but never share cursors.
actor OrbitMedia {
    private let folder: URL
    private var backend: Backend?
    private var idle: Task<(Data, URLResponse), Error>?
    private var running = false

    init(folder: URL) { self.folder = folder }

    func wake() { idle?.cancel() }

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
        let pending = try command(link, "pending")
        let exchange = try RelayExchange(link: link, pending: pending, wait: wait, media: true)
        if exchange.polling { idle = exchange.task }
        defer { idle = nil }
        var cursor = exchange.cursor
        var changed = false
        var more = true
        if let page = try await exchange.page() {
            idle = nil
            for row in page.changes {
                try Task.checkCancellation()
                let keys: [String] = try command(link, "apply", [
                    "cursor": row.cursor, "packet": ["id": row.id, "body": row.body]
                ]).read("changed")
                changed = changed || !keys.isEmpty
                cursor = row.cursor
                await Task.yield()
            }
            more = cursor < page.head
        }
        let state = try command(link, "status")
        return OrbitProgress(cursor: cursor, changed: changed, more: more, pending: try state.read("pending"),
                             conflicts: try state.read("conflicts"), receiving: try state.read("receiving"))
    }
}
