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
        let marker = try handle.data("DBCommand", [
            "kind": "query", "sql": "SELECT 1 FROM orbit_set_imports WHERE source='ios'",
            "args": [], "first_row_only": false
        ])
        guard try JSONSerialization.jsonObject(with: marker) as? [[Int]] == [] else { return }
        let shelf = try JSONDecoder().decode(StudyShelf.self, from: Data(contentsOf: shelfFile))
        let sets: [Object] = shelf.sets.map { item in
            ["id": UUID().uuidString.lowercased(), "name": item.name,
             "refs": item.refs.map { $0.object }]
        }
        _ = try handle.data("OrbitSync", ["action": "importStudySets", "source": "ios", "sets": sets])
    }

    func pairedSets(id: String? = nil, includeRefs: Bool = true) throws -> [StudySet] {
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

    func updatePairedSet(_ title: String, refs: [StudyRef], remove: Bool, expectedID: String?) throws {
        let existing = try expectedID.map { try studySet($0) }
        // A reused name must never redirect an old selection to another set.
        guard existing == nil || existing?.name == title else {
            throw OrbitError("The study set changed. Reopen Study sets.")
        }
        let members = refs.map { $0.object }
        let before = Set(existing?.refs ?? [])
        let after: Set<StudyRef>
        if let id = existing?.id {
            if remove && refs.isEmpty {
                try commitSet(["op": "delete", "id": id])
                after = []
            } else {
                try commitSet(["op": remove ? "remove" : "add", "id": id, "refs": members])
                after = remove ? before.subtracting(refs) : before.union(refs)
            }
        } else {
            guard !remove && !refs.isEmpty else { throw OrbitError("This set no longer exists.") }
            let set: Object = ["id": UUID().uuidString.lowercased(), "name": title, "refs": members]
            try commitSet(["op": "create", "set": set])
            after = Set(refs)
        }
        recordMembership(title, before, after)
    }

    private func commitSet(_ edit: Object) throws {
        try call("OrbitSync", ["action": "editStudySet", "edit": edit])
        idleRequest?.cancel()
    }
}

private extension StudyRef {
    var object: Object { ["note_guid": note_guid, "card_ord": card_ord] }
}
