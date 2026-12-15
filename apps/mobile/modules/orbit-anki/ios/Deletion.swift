import Foundation

// React holds only the preview while an alert is open. The native owner
// reads the same Rust projection as desktop, including on a local profile.
// No await is allowed between checking the revision and removing the rows.
// Otherwise a download could invalidate a confirmation we just checked.
enum DeletionTarget: String, Codable, Sendable {
    case deck, note
}

struct DeletionPreview: Codable, Sendable {
    let revision: String
    let path: String?
    let deleted, returned: Int
}

extension Collection {
    func deletionPreview(_ target: DeletionTarget, id: String) throws -> DeletionPreview {
        let preview = try call("OrbitSync", [
            "action": "deletionPreview", "target": target.rawValue, "id": id
        ])
        return try DeletionPreview(revision: preview.read("revision"), path: preview["path"] as? String,
                                   deleted: preview.read("deleted"), returned: preview.read("returned"))
    }

    func confirmDeletion(_ target: DeletionTarget, id: String, revision: String) throws {
        guard try deletionPreview(target, id: id).revision == revision else {
            throw OrbitError("The collection changed. Review the deletion again.")
        }
        switch target {
        case .deck: try call("RemoveDecks", ["dids": [id]])
        case .note: try call("RemoveNotes", ["noteIds": [id]])
        }
        widgetsChanged()
    }
}
