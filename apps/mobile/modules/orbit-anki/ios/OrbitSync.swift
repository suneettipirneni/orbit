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
        guard try !transfersPaused() else { throw OrbitError("Transfers paused.") }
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
        let cursor = exchange.read.cursor
        if exchange.read.polling { idleRequest = exchange.read.task }
        defer { idleRequest = nil }
        let response: RelayPage?
        do { response = try await exchange.page() }
        catch let error as RelayError {
            // Forget only the in-memory shortcuts. If the server has been
            // restored, retry from the local transaction that last committed.
            orbitReadAhead.discard()
            orbitUploads = RelayUploadWindow()
            return try .paused(error, call("OrbitSync", ["action": "status"]))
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
        // A pause can arrive while waiting for this response. Finish
        // committing it, but never launch a speculative upload afterwards.
        let mayPrefetch = !Task.isCancelled && (try? transfersPaused()) == false
        if page.compact, end < page.head, mayPrefetch {
            let pulling = end < orbitUploads.head
            if pulling || (try? call("OrbitSync", ["action": "status"])["pending"] as? Int) == 0 {
                orbitReadAhead.start(link: link, after: end, checkpoint: page.checkpoints?.end,
                                     receipt: orbitUploads.receipt(after: end))
            }
        } else if page.compact, end == page.head, mayPrefetch, exchange.canPipeline(page),
                  let next = try? call("OrbitSync", orbitUploads.request(limit: orbitWindow)),
                  next["cursor"] as? Int == cursor,
                  let packets = next["packets"] as? [Object], packets.count > 1 {
            orbitReadAhead.start(link: link, after: end, checkpoint: page.checkpoints?.end,
                                 packets: packets, encoded: orbitEncoded)
        }
        return try await replayOrbit(page, after: cursor)
    }
}
