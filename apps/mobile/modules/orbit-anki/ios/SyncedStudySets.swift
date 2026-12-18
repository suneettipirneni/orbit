// Members refer to cards by the note's stable identifier and which
// card it generated. A local card number can change across imports.
// Resolve references against this collection so editing a shared list
// never changes the card's deck or its review schedule.

import Foundation

extension Collection {
    // Upgrade only the paired copy. Keep the original file as a fallback.
    // The receipt and every imported set commit together inside the engine.
    func importStudyShelf(_ handle: Backend) throws {
        guard FileManager.default.fileExists(atPath: shelfFile.path) else { return }
        struct Receipt: Decodable { let imported: Bool }
        let status = try handle.data("OrbitSync", ["action": "studySetImportStatus", "source": "ios"])
        guard try !JSONDecoder().decode(Receipt.self, from: status).imported else { return }
        let shelf = try decodeShelf()
        let sets: [Object] = shelf.sets.map { item in
            ["id": UUID().uuidString.lowercased(), "name": item.name,
             "refs": item.refs.map { $0.object }]
        }
        _ = try handle.data("OrbitSync", ["action": "importStudySets", "source": "ios", "sets": sets])
        // Avoid decoding a large shelf twice during the first launch.
        checkedLegacyHistory = shelf.recent.isEmpty
    }

    func pairedSets(id: String? = nil, includeRefs: Bool = true) throws -> [StudySet] {
        try retryShelfImportIfNeeded()
        var query: Object = ["action": "studySets", "refs": includeRefs]
        if let id { query["id"] = id }
        let result = try call("OrbitSync", query)
        let sets: [Object] = try result.read("sets")
        return try JSONDecoder().decode([StudySet].self, from: JSONSerialization.data(withJSONObject: sets))
    }

    // Read membership only for the selected row. A remote delete can
    // arrive between rendering the shelf and tapping the row.
    func studySet(_ id: String) throws -> StudySet {
        try openIfNeeded()
        guard orbitLink != nil, let item = try pairedSets(id: id).first, item.deletedAt == nil else {
            throw OrbitError("This study set is no longer available.")
        }
        return item
    }

    func restoreSet(_ id: String, deletedAt: Int) throws {
        try openIfNeeded()
        guard orbitLink != nil else { throw OrbitError("Reopen Study sets.") }
        try commitSet(["op": "restore", "id": id, "deletedAt": deletedAt])
    }

    func updatePairedSet(_ edit: MembershipEdit) throws {
        let refs = edit.refs ?? []
        let members = refs.map { $0.object }
        if edit.op == .create {
            let set: Object = ["id": UUID().uuidString.lowercased(), "name": edit.name, "refs": members]
            try commitSet(["op": "create", "set": set])
            return recordMembership(edit.name, [], Set(refs))
        }
        // A reused name must never redirect an old selection to another set.
        guard edit.op != .replace, let id = edit.id, let item = try pairedSets(id: id).first,
              item.deletedAt == nil, item.name == edit.name else {
            throw OrbitError("The study set changed. Reopen Study sets.")
        }
        let before = Set(item.refs)
        try commitSet(["op": edit.op.rawValue, "id": id, "refs": members])
        let after = edit.op == .add ? before.union(refs) : before.subtracting(refs)
        recordMembership(edit.name, before, edit.op == .delete ? [] : after)
    }

    private func commitSet(_ edit: Object) throws {
        try retryShelfImportIfNeeded()
        try call("OrbitSync", ["action": "editStudySet", "edit": edit])
    }
}

private extension StudyRef {
    var object: Object { ["note_guid": note_guid, "card_ord": card_ord] }
}
