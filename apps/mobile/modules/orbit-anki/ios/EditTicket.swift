import CryptoKit
import Foundation

// The editor already has a draft before it sees a newer peer revision.
// Fingerprint that original draft, including its starting revision. If the
// owner merges a peer's tag with a local text change, a retry must still
// identify the request the user submitted, not the merged output.
//
//   draft A + local edit -> ticket T -> merge with B -> saved C
//   same draft + same T  -> saved receipt, even if C has since changed
//
// The command ID crosses the JavaScript bridge. Only the device's
// private journal needs the fingerprint, and no draft is copied into it.
struct EditTicket: Sendable {
    let id: String
    let kind: String
    let fingerprint: String

    private init<T: Encodable>(_ id: String, kind: String, input: T) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        self.id = id
        self.kind = kind
        fingerprint = SHA256.hash(data: try encoder.encode(input)).hex
    }

    static func note(_ id: String, _ draft: NoteDraft) throws -> Self {
        try Self(id, kind: "note", input: draft)
    }

    static func deck(_ id: String, name: String, deck: String, expected: String) throws -> Self {
        try Self(id, kind: "deck", input: [deck, expected, name])
    }

    var object: Object { ["id": id, "kind": kind, "fingerprint": fingerprint] }
}

extension Collection {
    func savedEdit(_ ticket: EditTicket) throws -> Bool {
        try call("OrbitSync", ["action": "editReceipt", "edit": ticket.object]).read("saved")
    }

    // This is a synchronous actor call. No incoming operation can land
    // between checking the editor's revision and applying its update.
    func commitEdit(_ ticket: EditTicket?, method: String, input: Object) throws {
        if let ticket, orbitLink != nil {
            try call("OrbitEdit", ["edit": ticket.object, "input": input])
        } else {
            try call(method, input)
        }
    }
}
