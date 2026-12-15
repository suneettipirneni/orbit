// A packet can travel as hex or Base64. They are two ways to spell the
// same encrypted bytes. Converting at the network boundary lets a retry
// change format without changing which saved edit it represents. Enforce
// the size of the decoded result as well as the wire form. A short string
// on the wire can expand substantially when returned to the local journal.

import Foundation

// Keep transport conversion away from the collection actor. The local
// journal, echo matching and native authentication always use lower-case hex.
enum RelayEncoding {
    private static let digits = Array("0123456789abcdef".utf8)
    private static let values: [UInt8] = {
        var table = [UInt8](repeating: 255, count: 256)
        for (index, digit) in digits.enumerated() { table[Int(digit)] = UInt8(index) }
        return table
    }()

    static func pack(_ hex: String) throws -> String {
        let chars = Array(hex.utf8)
        guard chars.count.isMultiple(of: 2) else { throw OrbitError("Invalid sync body.") }
        var bytes = [UInt8]()
        bytes.reserveCapacity(chars.count / 2)
        for i in stride(from: 0, to: chars.count, by: 2) {
            let high = values[Int(chars[i])], low = values[Int(chars[i + 1])]
            guard high < 16, low < 16 else { throw OrbitError("Invalid sync body.") }
            bytes.append(high << 4 | low)
        }
        return Data(bytes).base64EncodedString()
    }

    static func unpack(_ body: String, limit: Int = 8 * 1024 * 1024) throws -> String {
        guard body.utf8.count <= 4 * ((limit + 5) / 6),
              let data = Data(base64Encoded: body), data.count * 2 <= limit,
              data.base64EncodedString() == body else {
            throw OrbitError("Invalid encoded sync body.")
        }
        var result = [UInt8]()
        result.reserveCapacity(data.count * 2)
        for byte in data {
            result.append(digits[Int(byte >> 4)])
            result.append(digits[Int(byte & 15)])
        }
        return String(decoding: result, as: UTF8.self)
    }
}

struct RelayUpload: Sendable {
    static let collectionProtocol = 4
    struct Packet: Encodable, Sendable {
        let id: String
        let body: String
    }

    // A previous upload or an image shown early can be ahead of the
    // last row we replayed. Both rely on a longer list of changes than
    // the saved cursor can prove. Verify that list on the next request.
    struct Receipt: Encodable, Sendable {
        let cursor: Int
        let checkpoint: String
    }

    private struct Payload: Encodable {
        let cursor: Int
        let packets: [Packet]
        let wait: Bool
        let `protocol`: Int?
        let encoding: String?
        let checkpoint: String?
        let receipt: Receipt?
    }

    let cursor: Int
    let packets: [Packet]
    let wait: Bool
    let media: Bool
    let encoded: Bool
    var checkpoint: String? = nil
    var receipt: Receipt? = nil

    func data() throws -> Data {
        let pack = encoded && !packets.isEmpty
        let rows = pack ? try packets.map {
            Packet(id: $0.id, body: try RelayEncoding.pack($0.body))
        } : packets
        let encoder = JSONEncoder()
        encoder.outputFormatting = .withoutEscapingSlashes
        return try encoder.encode(Payload(cursor: cursor, packets: rows, wait: wait,
                                          protocol: media ? nil : Self.collectionProtocol, encoding: pack ? "base64" : nil,
                                          checkpoint: checkpoint, receipt: receipt))
    }
}
