import Foundation
import Testing
@testable import OrbitAnki

struct CollectionTests {
    @Test func sharedStudyCards() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        try await db.seedTestCards()
        let ids = try await db.search("", scope: "", deckID: nil)
        let cards = try await db.studyCards(ids: ids)
        #expect(cards.count == 6)
        let refs = cards.prefix(2).map(\.ref)
        try await db.editMembership(.init(op: .replace, name: "Exam", refs: refs))
        #expect(try await db.studySets().last?.refs == refs)
        #expect(try await db.localMembership("Exam")?.before == refs)
        await #expect(throws: OrbitError.self) {
            try await db.editMembership(.init(op: .replace, name: "Exam", before: [], refs: []))
        }
        let suspend = StudyChange(card: cards[0], suspend: true)
        _ = try await db.changeStudyCards([suspend], incoming: false)
        let active = try await db.studyCards(refs: refs)
        let mixed = active.map { StudyChange(card: $0, suspend: !$0.suspended) }
        let step = try await db.changeStudyCards(mixed, incoming: true)
        #expect(try await db.studySets().first?.refs.isEmpty == true)
        await #expect(throws: OrbitError.self) { try await db.changeStudyCards(mixed, incoming: true) }
        try await db.undoStudyChanges(step)
        #expect(try await db.studyCards(refs: refs) == active)
        _ = try await db.changeStudyCards(mixed, incoming: false)
        #expect(try await db.studySets().first?.refs == [refs[0]])
        let events = try await db.history()
        #expect(events.filter { $0.source == "Undo" }.count == 2)
        #expect(events.filter { $0.field == "State" }.count == 7)
        try await db.clearHistory()
        #expect(try await db.history().isEmpty)
        #expect(try await db.studySets().last?.refs == refs)
    }
    @Test func studySelectionRejectsLookalikeDeckRename() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        let deck = try await db.saveDeck("Science::Stars")
        try await db.save(NoteDraft(deckID: deck, fields: ["Nearest star", "Sun"], tags: ""))
        let ids = try await db.search("", scope: "", deckID: deck)
        let cards = try await db.studyCards(ids: ids)
        let selected = try #require(cards.first)
        #expect(selected.deck == "Science::Stars")

        // The preview is still open when a nested deck becomes a single
        // deck with the exact same visible breadcrumb.
        try await db.saveDeck("Science › Stars", id: deck)
        let change = StudyChange(card: selected, suspend: true)
        await #expect(throws: OrbitError.self) { try await db.changeStudyCards([change], incoming: true) }
        let current = try await db.studyCards(refs: [selected.ref])
        #expect(current.first?.deck == "Science › Stars")
        #expect(current.first?.suspended == false)
    }

    @Test func compactHistory() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        let events = (0..<200).map { index in
            HistoryEvent(ref: StudyRef(note_guid: "test-\(index)", card_ord: 0),
                         field: "State", before: "Suspended", after: "Active", source: "Browser")
        }
        // The legacy Swift writer mixed plain JSON and Foundation zlib
        // blocks. A new host must preserve both on its first launch.
        let journal = folder.appending(path: "Time Machine")
        try FileManager.default.createDirectory(at: journal, withIntermediateDirectories: true)
        let file = journal.appending(path: "\(Int(Date.now.timeIntervalSince1970 / 86400)).jsonl")
        let encoder = JSONEncoder()
        let packed = try (encoder.encode(events) as NSData).compressed(using: .zlib) as Data
        var lines = try encoder.encode([events[0]])
        lines.append(10)
        lines.append(try encoder.encode(packed))
        lines.append(10)
        try lines.write(to: file)
        let result = try await db.history()
        #expect(result.map(\.ref) == [events[0].ref] + events.map(\.ref))

        // And an older install can still read the next batch written by Rust.
        let refs = events.map(\.ref)
        try await db.editMembership(.init(op: .replace, name: "Exam", refs: refs))
        let appended = try Data(contentsOf: file).dropFirst(lines.count)
        let plainSize = try encoder.encode(events).count
        #expect(appended.count < plainSize / 2)
        let block = try JSONDecoder().decode(Data.self, from: Data(appended))
        let plain = try (block as NSData).decompressed(using: .zlib) as Data
        let decoded = try JSONDecoder().decode([HistoryEvent].self, from: plain)
        #expect(Set(decoded.map(\.ref)) == Set(refs))

    }
    @Test func filterCatalogAndSavedFace() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        let deck = try await db.saveDeck("Natural history::Field guide")
        try await db.save(NoteDraft(deckID: deck, fields: ["<b>Moss</b>", "Observed"], tags: "plot::north"))
        #expect(try await db.filterValues("deck").contains("Natural history\u{1f}Field guide"))
        #expect(try await db.filterValues("tag").contains("plot::north"))
        let matches = try await db.search(#"(deck:"Natural history" OR tag:other) -is:suspended tag:plot"#, scope: "is:new", deckID: deck)
        let row = try #require(try await db.readCardPage(nil, offset: 0, before: nil, limit: 60).rows.first)
        #expect(matches == [row.id])
        // New Basic input is plain text. Editing a saved field accepts Anki HTML.
        let original = try await db.detail(row.id)
        #expect(original.face.front.contains("&lt;b&gt;Moss&lt;/b&gt;"))
        var draft = original.draft
        draft.fields[0] = "<b>Moss</b>"
        try await db.save(draft)
        let detail = try await db.detail(row.id)
        #expect(try await db.filterValues("note").contains(detail.noteType ?? ""))
        #expect(try await db.filterValues("card").contains(detail.template ?? ""))
        #expect(detail.face.front.contains("<b>Moss</b>"))
        #expect(detail.face.back.contains("Observed"))
        #expect(detail.history.isEmpty)
        await #expect(throws: OrbitError.self) { try await db.filterValues("unknown") }
    }

    @Test func offlineStudy() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        let deck = try await db.saveDeck("Languages::Italian")
        try await db.save(NoteDraft(deckID: deck, fields: ["A < B", "Ciao"], tags: "marked test"))
        let tree = try await db.decks()
        #expect(tree.first?.due == 1)
        #expect(tree.reduce(0, { $0 + $1.totalIncludingChildren }) == 1)
        let ids = try await db.search("Ciao", scope: "tag:marked", deckID: deck)
        let row = try #require(try await db.readCardPage(nil, offset: 0, before: nil, limit: 60).rows.first)
        #expect(ids == [row.id])
        #expect(row.title == "A < B")
        #expect(row.tags.contains("marked"))
        var draft = try await db.detail(row.id).draft
        draft.fields[1] = "Buongiorno"
        try await db.save(draft)
        let turn = try #require(try await db.next(deck))
        #expect(turn.face.back.contains("Buongiorno"))
        #expect(turn.intervals.count == 4)
        try await db.grade(turn.id, .easy)
        await #expect(throws: OrbitError.self) { try await db.grade(turn.id, .again) }
        #expect(try await db.next(deck) == nil)
        #expect(try await db.todayTotals()?.ratings == [0, 0, 0, 1])
        let detail = try await db.detail(row.id)
        #expect(detail.history.first?.rating == 4)
        #expect(try await db.history().last?.field == "Reviews")
        #expect(detail.deck == "Languages::Italian")
        #expect(try await db.weekCounts().reduce(0, +) == 1)
        try await db.undo()
        #expect(try await db.next(deck)?.cardID == row.id)
        #expect(try await db.todayTotals()?.count == 0)
        try await db.deleteNote(try #require(draft.id))
        #expect(try await db.decks().reduce(0, { $0 + $1.totalIncludingChildren }) == 0)
    }

    @Test func searchWindows() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        let deck = try await db.saveDeck("Large")
        let empty = try await db.readCardPage(nil, offset: 0, before: nil, limit: 60)
        #expect(empty.total == 0 && empty.rows.isEmpty)
        for number in 1...125 {
            try await db.save(NoteDraft(deckID: deck, fields: ["Item \(number)", "Answer"], tags: "marked"))
        }
        let filtered = try await db.openCardSearch("Item", scope: "tag:marked", deckID: deck)
        let cancelled = try await db.openCardSearch("Item", scope: "", deckID: nil)
        await db.endSearch(cancelled.token)
        await #expect(throws: OrbitError.self) {
            try await db.readCardPage(cancelled.token, offset: 0, before: nil, limit: 60)
        }
        let ids = try await db.search("", scope: "", deckID: nil)
        for token in [nil, filtered.token] {
            let first = try await db.readCardPage(token, offset: 0, before: nil, limit: 60)
            #expect((first.total ?? filtered.total) == 125 && first.rows.count == 60)
            let second = try await db.readCardPage(token, offset: 60, before: first.rows.last?.id, limit: 60)
            let last = try await db.readCardPage(token, offset: 120, before: second.rows.last?.id, limit: 60)
            #expect(last.rows.count == 5 && last.consumed == 5)
            #expect((first.rows + second.rows + last.rows).map(\.id) == ids)
        }
        await db.endSearch(filtered.token)
    }

    @Test func deckTransfer() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        try await db.seedTestCards()
        let deck = try #require(try await db.decks().first)
        let package = try await db.exportDeck(deck.id)
        defer { try? FileManager.default.removeItem(at: package.deletingLastPathComponent()) }
        let copy = Collection(folder: folder.appending(path: "copy"))
        _ = try await copy.importDeck(package, keepScheduling: true)
        #expect(try await copy.decks().reduce(0, { $0 + $1.totalIncludingChildren }) == 6)
        _ = try await copy.importDeck(package, keepScheduling: false)
        #expect(try await copy.decks().reduce(0, { $0 + $1.totalIncludingChildren }) == 6)
        try await db.saveDeck("Sky", id: deck.id)
        #expect(try await db.decks().first?.name == "Sky")
        try await db.deleteDeck(deck.id)
        #expect(try await db.decks().reduce(0, { $0 + $1.totalIncludingChildren }) == 0)
    }
}

// Exercise the same bounded SQLite projections as the TypeScript client.
// Rendering, calendar boundaries and cover joins are tested in study-sync.
extension Collection {
    func todayTotals() throws -> Totals? {
        let end = Date(timeIntervalSince1970: Double(try studyTiming().cutoff))
        let start = try #require(Calendar.current.date(byAdding: .day, value: -1, to: end))
        return try reviewDays([start, end].map { Int($0.timeIntervalSince1970 * 1000) }).first
    }

    func weekCounts() throws -> [Int] {
        let timing = try studyTiming()
        var counts = Array(repeating: 0, count: 7)
        for row in try scheduledCounts(today: timing.today, cutoff: timing.cutoff) {
            counts[row[0]] = row[1]
        }
        return counts
    }
}

extension Collection {
    func seedTestCards() throws {
        let deck = try saveDeck("Astronomy")
        for index in 1...6 { try save(NoteDraft(deckID: deck, fields: ["Item \(index)", "Answer"], tags: "astronomy")) }
    }
}

struct LibraryItems: Codable, Sendable {
    let orbitDeckCovers: [String: DeckArt]
    let savedFilters: [String: String]
    let flagLabels: [String: String]
}

struct DeckArt: Codable, Sendable {
    let tone, scene, symbol, lettering: String
}

struct Deck: Identifiable, Codable, Sendable {
    let deckId: String
    let name: String
    var children: [Deck]
    let newCount, learnCount, reviewCount, totalIncludingChildren: Int
    let filtered: Bool
    var id: String { deckId }
    var due: Int { newCount + learnCount + reviewCount }
    var branch: [Deck] { [self] + children.flatMap(\.branch) }
}

extension Collection {
    func libraryItems() throws -> LibraryItems {
        let data = try studyData(["action": "library"])
        return try JSONDecoder().decode(LibraryItems.self, from: data)
    }

    func decks() throws -> [Deck] {
        try JSONDecoder().decode([Deck].self, from: studyData(["action": "decks"]))
    }

    func saveCover(_ id: String, json: String) throws {
        let cover = try JSONSerialization.jsonObject(with: Data(json.utf8), options: .fragmentsAllowed)
        _ = try studyData(["action": "saveCover", "id": id, "cover": cover])
    }

    struct Totals: Codable, Sendable {
        let ratings: [Int]
        let milliseconds: Int
        var count: Int { ratings.reduce(0, +) }
    }

    func reviewDays(_ boundaries: [Int]) throws -> [Totals] {
        try JSONDecoder().decode([Totals].self, from: studyData([
            "action": "reviewDays", "boundaries": boundaries,
        ]))
    }

    func scheduledCounts(today: Int, cutoff: Int) throws -> [[Int]] {
        try JSONDecoder().decode([[Int]].self, from: studyData([
            "action": "scheduledCounts", "today": today, "cutoff": cutoff
        ]))
    }
}
