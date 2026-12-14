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

    private func readShelf() throws -> StudyShelf {
        guard FileManager.default.fileExists(atPath: shelfFile.path) else { return StudyShelf() }
        var shelf = try JSONDecoder().decode(StudyShelf.self, from: Data(contentsOf: shelfFile))
        let cutoff = Date.now.addingTimeInterval(-30 * 86400)
        if !shelf.recent.isEmpty {
            try record(shelf.recent.filter { $0.value >= cutoff }.map {
                HistoryEvent(ref: $0.key, field: "State", before: "Suspended", after: "Active",
                             source: "Browser", time: $0.value)
            }.sorted { $0.time < $1.time })
            shelf.recent.removeAll()
            try writeShelf(shelf)
        }
        return shelf
    }

    private func writeShelf(_ value: StudyShelf) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try JSONEncoder().encode(value).write(to: shelfFile, options: .atomic)
    }

    func studySets(includeRefs: Bool = true) throws -> [StudySet] {
        try openIfNeeded()
        var shelf: StudyShelf
        if orbitLink != nil {
            // Only the one-time history conversion still needs the legacy JSON.
            if !checkedLegacyHistory {
                _ = try readShelf()
                checkedLegacyHistory = true
            }
            shelf = StudyShelf(sets: try pairedSets(includeRefs: includeRefs))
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
        let byRef = !refs.isEmpty
        let values = byRef ? Array(Set(refs.map(\.note_guid))) : ids
        let json = String(decoding: try JSONEncoder().encode(values), as: UTF8.self)
        let requested = Set(refs)
        return try rows("""
            SELECT n.guid, c.ord, c.id, substr(n.sfld,1,240), d.name, c.queue
            FROM cards c JOIN notes n ON n.id=c.nid JOIN decks d ON d.id=c.did
            WHERE \(byRef ? "n.guid" : "c.id") IN (SELECT value FROM json_each(?))
            """, [json]).compactMap { record in
                guard let guid = record[0] as? String, let ord = record[1] as? Int,
                      let id = record[2] as? Int, let deck = record[4] as? String,
                      let queue = record[5] as? Int else { return nil }
                let ref = StudyRef(note_guid: guid, card_ord: ord)
                guard !byRef || requested.contains(ref) else { return nil }
                return StudyCard(ref: ref, id: String(id), title: String(describing: record[3]),
                                 deck: deck.replacingOccurrences(of: "\u{1f}", with: " › "), suspended: queue == -1)
            }
    }

    func changeStudyCards(_ changes: [StudyChange], incoming: Bool) throws -> Int {
        let ids = changes.map { $0.card.id }
        guard !ids.isEmpty, Set(ids).count == ids.count else { throw OrbitError("Choose distinct cards.") }
        let current = try studyCards(refs: changes.map { $0.card.ref })
        let matches = Dictionary(grouping: current, by: \.ref)
        guard changes.allSatisfy({ matches[$0.card.ref] == [$0.card] && $0.card.suspended != $0.suspend }) else {
            throw OrbitError("The selection changed. Review the cards again.")
        }
        let suspend = changes.filter(\.suspend).map { $0.card.id }
        let restore = changes.filter { !$0.suspend }
        let step: Int = try call("AddCustomUndoEntry", ["val": "Apply study set"]).read("val")
        do {
            if !suspend.isEmpty {
                try call("BuryOrSuspendCards", ["cardIds": suspend, "mode": "SUSPEND"])
            }
            if !restore.isEmpty {
                try call("RestoreBuriedAndSuspendedCards", ["cids": restore.map { $0.card.id }])
            }
            try call("MergeUndoEntries", ["val": step])
        } catch {
            try call("MergeUndoEntries", ["val": step])
            try undo()
            throw error
        }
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
