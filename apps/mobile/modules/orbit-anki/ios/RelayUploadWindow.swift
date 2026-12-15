// A phone that was offline can have a long queue in each direction.
// Suppose the server stores grades A and B at 89 and 90, while the phone
// has only replayed through 40. The next upload may start after B. The
// next download still starts at 41. Keep both positions until replay
// catches up, just as sync-client/src/relay/upload-window.ts does on desktop.

import Foundation

// A successful POST is a storage receipt. It lets us seek past one
// immutable outbox row, but only ordered replay can retire that row.
// Losing this hint at restart simply resends the same packet IDs.
struct RelayUploadWindow {
    private(set) var head = 0
    private(set) var checkpoint: String?

    // If we still expect an echo, verify that the server retains it
    // even when our own saved position is far behind that upload.
    func receipt(after cursor: Int) -> RelayUpload.Receipt? {
        guard let checkpoint, head > cursor else { return nil }
        return RelayUpload.Receipt(cursor: head, checkpoint: checkpoint)
    }
    private var after: String?

    func request(limit: Int) -> Object {
        var request: Object = ["action": "pending", "limit": limit]
        if let after { request["after"] = after }
        return request
    }

    mutating func stored(_ id: String?, through page: RelayPage) {
        guard let id else { return }
        after = id
        head = page.head
        checkpoint = page.checkpoints?.head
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
         uploads: RelayUploadWindow, ahead: inout RelayReadAhead) throws {
        let packets: [Object] = try pending.read("packets")
        let through = uploads.head
        let following = through > 0 && !packets.isEmpty
        var offset = pending
        offset["packets"] = [Object]()
        if let buffered = try ahead.take(for: following ? offset : pending) {
            read = buffered
            var next: Object = ["cursor": through, "packets": packets]
            next["checkpoint"] = uploads.checkpoint
            upload = following ? try RelayExchange(link: link, pending: next, wait: false, encoded: encoded) : nil
        } else {
            let cursor: Int = try pending.read("cursor")
            read = try RelayExchange(link: link, pending: pending, wait: wait && through == 0,
                                     encoded: encoded, receipt: uploads.receipt(after: cursor))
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
