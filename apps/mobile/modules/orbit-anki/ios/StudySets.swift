import Foundation

struct StudyRef: Codable, Hashable, Sendable {
    let note_guid: String
    let card_ord: Int
}

struct StudyCard: Codable, Equatable, Sendable {
    let ref: StudyRef
    let id: String
    let title: String
    let deck: String
    let suspended: Bool
}

struct StudyChange: Codable, Sendable {
    let card: StudyCard
    let suspend: Bool
}

struct StudySet: Codable, Sendable {
    var id: String? = nil
    var deletedAt: Int? = nil
    var count: Int? = nil
    var name: String
    var refs: [StudyRef]
}

struct StudyShelf: Codable, Sendable {
    var sets: [StudySet] = []
    var recent: [StudyRef: Date] = [:]
}

extension Collection {
    var shelfFile: URL { folder.appending(path: "study-sets.json") }

    func decodeShelf() throws -> StudyShelf {
        try JSONDecoder().decode(StudyShelf.self, from: Data(contentsOf: shelfFile))
    }

    private func readShelf() throws -> StudyShelf {
        guard FileManager.default.fileExists(atPath: shelfFile.path) else { return StudyShelf() }
        var shelf = try decodeShelf()
        try migrateHistory(&shelf)
        return shelf
    }

    private func migrateHistory(_ shelf: inout StudyShelf) throws {
        let cutoff = Date.now.addingTimeInterval(-30 * 86400)
        if !shelf.recent.isEmpty {
            try record(shelf.recent.filter { $0.value >= cutoff }.map {
                HistoryEvent(ref: $0.key, field: "State", before: "Suspended", after: "Active",
                             source: "Browser", time: $0.value)
            }.sorted { $0.time < $1.time })
            shelf.recent.removeAll()
            try writeShelf(shelf)
        }
    }

    private func writeShelf(_ value: StudyShelf) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try JSONEncoder().encode(value).write(to: shelfFile, options: .atomic)
        // Unpaired shelves live in a file and bypass SQLite.
        tablesChanged(["tables": ["orbit_sets"]])
    }

    func studySets(includeRefs: Bool = true) throws -> [StudySet] {
        try openIfNeeded()
        var shelf: StudyShelf
        if orbitLink != nil {
            shelf = StudyShelf(sets: try pairedSets(includeRefs: includeRefs))
            // The paired read above already checked the Rust import
            // receipt. The old file may now be missing or damaged. Only
            // private activity history can still need it. Never write an
            // empty shelf over unreadable data, or hide a migration failure.
            if !checkedLegacyHistory {
                if var legacy = try? decodeShelf() {
                    try migrateHistory(&legacy)
                }
                checkedLegacyHistory = true
            }
        } else {
            shelf = try readShelf()
        }
        let timing = try call("SchedTimingToday")
        let cutoff: String = try timing.read("nextDayAt")
        let end = Date(timeIntervalSince1970: Double(cutoff) ?? 0)
        let start = Calendar.current.date(byAdding: .day, value: -1, to: end) ?? .now
        let recent = try history(since: start).filter {
            $0.source == "Browser" && $0.field == "State" && $0.after == "Active"
        }.map(\.ref)
        let active = try studyCards(refs: recent).filter { !$0.suspended }.map(\.ref)
        shelf.sets.insert(StudySet(name: "Unsuspended today", refs: active), at: 0)
        return shelf.sets
    }

    func updateSet(_ name: String, refs: [StudyRef], remove: Bool, expectedID: String? = nil) throws {
        try openIfNeeded()
        let title = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty, title.utf16.count <= 180, title != "Unsuspended today" else {
            throw OrbitError("Choose a different name for this set.")
        }
        if orbitLink != nil {
            try updatePairedSet(title, refs: refs, remove: remove, expectedID: expectedID)
            return
        }
        var shelf = try readShelf()
        let old = Set(shelf.sets.first { $0.name == title }?.refs ?? [])
        if let index = shelf.sets.firstIndex(where: { $0.name == title }) {
            if remove && refs.isEmpty {
                shelf.sets.remove(at: index)
            } else if remove {
                let removed = Set(refs)
                shelf.sets[index].refs.removeAll { removed.contains($0) }
            } else {
                var seen = Set(shelf.sets[index].refs)
                shelf.sets[index].refs += refs.filter { seen.insert($0).inserted }
            }
        } else if !remove && !refs.isEmpty {
            var seen = Set<StudyRef>()
            shelf.sets.append(StudySet(name: title, refs: refs.filter { seen.insert($0).inserted }))
        }
        try writeShelf(shelf)
        let next = Set(shelf.sets.first { $0.name == title }?.refs ?? [])
        recordMembership(title, old, next)
    }

    func recordMembership(_ title: String, _ old: Set<StudyRef>, _ next: Set<StudyRef>) {
        try? record(old.symmetricDifference(next).map {
            HistoryEvent(ref: $0, field: "Set · " + title, before: old.contains($0) ? "Included" : "Absent",
                         after: next.contains($0) ? "Included" : "Absent", source: "Study set")
        })
    }

    func studyCards(ids: [String] = [], refs: [StudyRef] = []) throws -> [StudyCard] {
        guard !ids.isEmpty || !refs.isEmpty else { return [] }
        var input: Object = ["action": "studyCards"]
        if refs.isEmpty {
            input["ids"] = ids
        } else {
            input["refs"] = refs.map { ["note_guid": $0.note_guid, "card_ord": $0.card_ord] as Object }
        }
        // Keep the original deck path for the stale-selection check. A
        // literal “A › B” and a child deck “A::B” can look identical in UI.
        struct Selection: Decodable { let cards: [StudyCard] }
        return try JSONDecoder().decode(Selection.self, from: data("OrbitSync", input)).cards
    }

    func changeStudyCards(_ changes: [StudyChange], incoming: Bool) throws -> Int {
        let ids = changes.map { $0.card.id }
        guard !ids.isEmpty, Set(ids).count == ids.count else { throw OrbitError("Choose distinct cards.") }
        let current = try studyCards(refs: changes.map { $0.card.ref })
        let matches = Dictionary(grouping: current, by: \.ref)
        guard changes.allSatisfy({ matches[$0.card.ref] == [$0.card] && $0.card.suspended != $0.suspend }) else {
            throw OrbitError("The selection changed. Review the cards again.")
        }
        // StudyCard uses strings at the JS boundary. Pass the exact native
        // integer IDs to the same atomic scheduler command as desktop.
        // Its single undo step identifies both halves in local history.
        var suspend: [Int64] = []
        var restore: [Int64] = []
        for change in changes {
            guard let id = Int64(change.card.id) else { throw OrbitError("Invalid card ID.") }
            if change.suspend { suspend.append(id) } else { restore.append(id) }
        }
        let step: Int = try call("OrbitStudyPatch", [
            "suspend": suspend, "restore": restore
        ]).read("step")
        issued = nil
        widgetsChanged()
        try? record(changes.map {
            HistoryEvent(ref: $0.card.ref, field: "State", before: $0.suspend ? "Active" : "Suspended",
                         after: $0.suspend ? "Suspended" : "Active", source: incoming ? "Study set" : "Browser")
        }, step: step)
        return step
    }

    func undoStudyChanges(_ step: Int) throws {
        let status = try call("GetUndoStatus")
        guard status["lastStep"] as? Int == step, status["undo"] as? String == "Apply study set" else {
            throw OrbitError("A newer collection change is available.")
        }
        try undo()
    }
}
