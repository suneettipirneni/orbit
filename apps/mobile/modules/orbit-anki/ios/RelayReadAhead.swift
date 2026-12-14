import Foundation

// One read-only page per collection. The request can finish while the
// owner yields between SQLite commits. Only syncOrbit can consume it,
// after checking the durable cursor and the local upload queue again.
struct RelayReadAhead {
    private var exchange: RelayExchange?
    private var deadline = ContinuousClock.now
    var cursor: Int? { exchange?.cursor }

    mutating func start(link: OrbitLink, after cursor: Int) {
        discard()
        deadline = .now.advanced(by: .seconds(15))
        exchange = try? RelayExchange(link: link, pending: ["cursor": cursor, "packets": [Object]()],
                                      wait: false)
    }

    mutating func take(for pending: Object) throws -> RelayExchange? {
        guard let exchange else { return nil }
        let cursor: Int = try pending.read("cursor")
        let packets: [Object] = try pending.read("packets")
        guard packets.isEmpty, exchange.cursor == cursor, ContinuousClock.now < deadline else {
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
