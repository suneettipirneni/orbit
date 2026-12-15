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
    enum Kind: String, Sendable { case note, deck }
    let kind: Kind
    let fingerprint: String

    private init<T: Encodable>(_ id: String, kind: Kind, input: T) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        self.id = id
        self.kind = kind
        fingerprint = SHA256.hash(data: try encoder.encode(input)).hex
    }

    static func note(_ id: String, _ draft: NoteDraft) throws -> Self {
        try Self(id, kind: .note, input: draft)
    }

    static func deck(_ id: String, name: String, deck: String, expected: String) throws -> Self {
        try Self(id, kind: .deck, input: [deck, expected, name])
    }

    var object: Object { ["id": id, "kind": kind.rawValue, "fingerprint": fingerprint] }
}

extension Collection {
    func savedEdit(_ ticket: EditTicket) throws -> Bool {
        try call("OrbitSync", ["action": "editReceipt", "edit": ticket.object]).read("saved")
    }

    // This is a synchronous actor call. No incoming operation can land
    // between checking the editor's revision and applying its update.
    func commitEdit(_ ticket: EditTicket?, change: EditorChange) throws {
        if let ticket, orbitLink != nil {
            // The paired writer selects its native operation from the
            // receipt. Reject mismatches before a ticket can attest to
            // a different edit from the one the local writer would run.
            guard ticket.kind == change.kind else { throw OrbitError("Unexpected edit ticket.") }
            try call("OrbitEdit", ["edit": ticket.object, "input": change.input])
        } else {
            switch change {
            case .note: try call("UpdateNotes", change.input)
            case .deck: try call("RenameDeck", change.input)
            }
        }
    }
}

// Local profiles and paired profiles share the same payload. Keep the
// two shapes here so the editor cannot pass a free-form RPC name or
// accidentally wrap a deck rename in a note update.
enum EditorChange {
    case note(Object)
    case deck(id: String, name: String)

    var kind: EditTicket.Kind {
        switch self {
        case .note: .note
        case .deck: .deck
        }
    }

    var input: Object {
        switch self {
        case .note(let note): ["notes": [note]]
        case .deck(let id, let name): ["deckId": id, "newName": name]
        }
    }
}
