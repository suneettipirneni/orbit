// A phone that was offline can have a long queue in each direction.
// Suppose the server stores grades A and B at 89 and 90, while the phone
// has only replayed through 40. The next upload may start after B. The
// next download still starts at 41. Keep both positions until replay
// catches up, just as sync-client/src/upload-window.ts does on desktop.

import Foundation

// A successful POST is a storage receipt. It lets us seek past one
// immutable outbox row, but only ordered replay can retire that row.
// Losing this hint at restart simply resends the same packet IDs.
struct RelayUploadWindow {
    private(set) var head = 0
    private var after: String?

    func request(limit: Int) -> Object {
        var request: Object = ["action": "pending", "limit": limit]
        if let after { request["after"] = after }
        return request
    }

    mutating func stored(_ id: String?, through checkpoint: Int) {
        guard let id else { return }
        after = id
        head = checkpoint
    }

    mutating func applied(through cursor: Int) {
        if cursor >= head { self = RelayUploadWindow() }
    }
}

// A second batch may accompany an in-flight catch-up read. Start its
// response at the known server head to avoid fetching the backlog twice.
// Never apply that response. The read owns the only contiguous prefix.
struct CollectionExchange: Sendable {
    let read: RelayExchange
    var lastID: String? { (upload ?? read).batch.last?.id }

    // A mixed catch-up page stays on the normal read path. Only a
    // contiguous batch of our own ordered decisions enables pipelining.
    func canPipeline(_ page: RelayPage) -> Bool {
        let batch = read.batch
        guard upload == nil, batch.count >= 64, batch.count == page.changes.count else { return false }
        return zip(batch, page.changes).allSatisfy { packet, entry in
            packet.id == entry.id && packet.body == entry.body
        }
    }
    private let upload: RelayExchange?

    init(link: OrbitLink, pending: Object, wait: Bool, encoded: Bool,
         through: Int, ahead: inout RelayReadAhead) throws {
        let packets: [Object] = try pending.read("packets")
        let cursor: Int = try pending.read("cursor")
        let following = through > 0 && !packets.isEmpty
        let offset: Object = ["cursor": cursor, "packets": [Object]()]
        if let buffered = try ahead.take(for: following ? offset : pending) {
            read = buffered
            upload = following ? try RelayExchange(link: link,
                pending: ["cursor": through, "packets": packets], wait: false, encoded: encoded) : nil
        } else {
            read = try RelayExchange(link: link, pending: pending,
                                     wait: wait && through == 0, encoded: encoded)
            upload = nil
        }
    }

    func page() async throws -> RelayPage? {
        guard let upload else { return try await read.page() }
        // Both network tasks already started. Stop the other on failure,
        // leaving the previous anchor and all durable packets retryable.
        defer {
            read.task.cancel()
            upload.task.cancel()
        }
        guard let receipt = try await upload.page(), let prefix = try await read.page() else { return nil }
        return RelayPage(prefix: prefix, receipt: receipt)
    }
}
