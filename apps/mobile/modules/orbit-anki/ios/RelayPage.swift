// A page is the next stretch of the server's numbered list. If we have
// saved through 40, the first row must be 41 even if the server already
// has 90 rows. Accepting a gap would make the phone skip an edit forever.
// Rebuild an omitted body only from the exact upload that produced this
// reply. Match the checks in sync-client/src/relay/delta.ts on desktop.

import Foundation

// Keep the wire format separate from the packets that may reach SQLite.
// A compact echo can refer only to bytes sent in this HTTP request.
struct RelayPage: Sendable {
    struct Entry: Sendable {
        let cursor: Int
        let id: String
        let body: String
        let verdict: String?
    }
    let head: Int
    let changes: [Entry]
    let preview: [Entry]
    let compact: Bool
    let encoded: Bool
    var initial: Data? = nil

    // If a download only fits rows 41...56 of a 90-row log, use the
    // fingerprint at 56 for the next read and the one at 90 for a parallel
    // upload. Rust computes its own fingerprint as it commits each row.
    struct Checkpoints: Decodable, Sendable {
        let end: String
        let head: String
    }
    var checkpoints: Checkpoints? = nil

    // Only ordered reads contribute data. The upload response can
    // extend the known head and narrow negotiated capabilities.
    init(prefix: RelayPage, receipt: RelayPage) {
        head = max(prefix.head, receipt.head)
        let tip = receipt.head >= prefix.head ? receipt : prefix
        if let end = prefix.checkpoints?.end, let digest = tip.checkpoints?.head {
            checkpoints = Checkpoints(end: end, head: digest)
        }
        changes = prefix.changes
        preview = []
        compact = prefix.compact && receipt.compact
        encoded = prefix.encoded && receipt.encoded
    }

    // The relay can substitute one requested seed object only for an
    // empty media page. This response cannot acknowledge any log entry.
    init(initial: Data, cursor: Int) {
        head = cursor
        changes = []
        preview = []
        compact = false
        encoded = false
        self.initial = initial
    }

    private struct Response: Decodable {
        struct Row: Decodable {
            let cursor: Int
            let id: String
            let body: String?
            let echo: Bool?
            let verdict: String?
        }
        let delta: Int?
        let encoding: String?
        let head: Int
        let changes: [Row]
        let preview: [Row]?
        let checkpoints: Checkpoints?
    }

    init(_ bytes: Data, cursor: Int, media: Bool, submitted: [String: String], checkpoint: String? = nil) throws {
        let response = try JSONDecoder().decode(Response.self, from: bytes)
        compact = !media && response.delta == 1
        let packed = response.encoding == "base64"
        encoded = packed
        head = response.head
        guard response.encoding == nil || packed, response.delta == nil || compact, head >= cursor,
              response.changes.count <= (compact ? 256 : 64),
              !response.changes.isEmpty || head == cursor else {
            throw OrbitError("Invalid sync page.")
        }

        var expected = cursor
        var seen = Set<String>()
        var entries = [Entry]()
        for row in response.changes {
            guard media || ["accepted", "rebased", "conflict", "staged", "legacy"].contains(row.verdict ?? "") else {
                throw OrbitError("Missing Orbit server decision.")
            }
            guard row.cursor > expected, row.cursor <= head, row.cursor - expected == 1,
                  seen.insert(row.id).inserted else {
                throw OrbitError("Missing sync operation.")
            }
            let body: String
            if let echo = row.echo {
                guard compact, echo, row.body == nil, let original = submitted[row.id] else {
                    throw OrbitError("Invalid sync echo.")
                }
                body = original
            } else {
                guard let full = row.body else { throw OrbitError("Missing sync body.") }
                body = packed ? try RelayEncoding.unpack(full) : full
            }
            guard row.id.utf8.count == 24, (32...8 * 1024 * 1024).contains(body.utf8.count),
                  body.utf8.count.isMultiple(of: 2), Self.isHex(row.id), Self.isHex(body) else {
                throw OrbitError("Corrupt sync operation.")
            }
            entries.append(Entry(cursor: row.cursor, id: row.id, body: body, verdict: row.verdict))
            expected = row.cursor
        }
        if let checkpoint {
            guard let pair = response.checkpoints, OrbitLink.validID(pair.end), OrbitLink.validID(pair.head),
                  expected != head || pair.end == pair.head,
                  !entries.isEmpty || pair.end == checkpoint else {
                throw OrbitError("Invalid sync checkpoints.")
            }
            checkpoints = pair
        }
        changes = entries
        // Preview entries need not be consecutive. The native journal
        // authenticates their order, complete digest and requested filename.
        if media, let rows = response.preview, rows.count <= 8 {
            preview = rows.compactMap { row in
                guard var body = row.body, body.utf8.count <= 256 * 1024 else { return nil }
                if packed {
                    guard let decoded = try? RelayEncoding.unpack(body, limit: 256 * 1024) else { return nil }
                    body = decoded
                }
                return Entry(cursor: row.cursor, id: row.id, body: body, verdict: nil)
            }
        } else { preview = [] }
    }

    private static func isHex(_ value: String) -> Bool {
        value.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }
}
