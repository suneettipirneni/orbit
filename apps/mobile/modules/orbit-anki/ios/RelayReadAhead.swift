// Read-ahead means starting the next download before the last one has
// finished saving. The next starting point is still a prediction.
//
//   received 41...60 -> ask for 61 while saving
//   saved to 60      -> use that answer if the outgoing queue still matches
//   saved to 55      -> discard and ask for 56
//
// Keep this check in sync with the TypeScript client's read-ahead.ts.
// A response in memory must never serve as a saved checkpoint.

import Foundation

// One buffered page per collection. The request can finish while the
// owner yields between SQLite commits. Only syncOrbit can consume it,
// after checking the durable cursor and the local upload queue again.
struct RelayReadAhead {
    private var exchange: RelayExchange?
    private var deadline = ContinuousClock.now
    var cursor: Int? { exchange?.cursor }

    var batchCount: Int { exchange?.batch.count ?? 0 }

    mutating func start(link: OrbitLink, after cursor: Int, packets: [Object] = [], encoded: Bool = false) {
        discard()
        deadline = .now.advanced(by: .seconds(15))
        exchange = try? RelayExchange(link: link, pending: ["cursor": cursor, "packets": packets],
                                      wait: false, encoded: encoded)
    }

    mutating func take(for pending: Object) throws -> RelayExchange? {
        guard let exchange else { return nil }
        let cursor: Int = try pending.read("cursor")
        let packets: [Object] = try pending.read("packets")
        // Appends during replay are allowed. Only the original prefix
        // belongs to this response, so later writes stay in the queue.
        let batch = exchange.batch
        guard cursor == exchange.cursor, ContinuousClock.now < deadline,
              batch.isEmpty == packets.isEmpty, batch.count <= packets.count,
              zip(batch, packets).allSatisfy({ row, packet in
                  row.id == packet["id"] as? String && row.body == packet["body"] as? String
              }) else {
            discard()
            return nil
        }
        self.exchange = nil
        return exchange
    }

    mutating func discard() {
        exchange?.task.cancel()
        exchange = nil
    }
}
