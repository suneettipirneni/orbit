import Foundation
#if SWIFT_PACKAGE
import COrbit
#endif

typealias Object = [String: Any]

extension Dictionary where Key == String, Value == Any {
    func read<T>(_ key: String) throws -> T {
        guard let value = self[key] as? T else {
            throw OrbitError("Anki returned an unexpected value for \(key).")
        }
        return value
    }
}

// The handle never leaves Collection's actor. Only Sendable models reach SwiftUI.
final class Backend {
    let pointer: OpaquePointer

    init() throws {
        guard let handle = orbit_create() else { throw OrbitError("Couldn’t start Anki.") }
        pointer = handle
    }

    deinit { orbit_destroy(pointer) }

    func data(_ method: String, _ input: Object) throws -> Data {
        let json = try JSONSerialization.data(withJSONObject: input)
        var failed = false
        let output = orbit_call(pointer, method, String(decoding: json, as: UTF8.self), &failed)
        defer { orbit_free_string(output) }
        if failed { throw OrbitError(String(cString: output)) }
        return Data(bytes: output, count: strlen(output))
    }
}

actor Collection {
    let folder: URL
    let transfers: OrbitMedia
    private var media: URL { folder.appending(path: "collection.media") }
    private var backend: Backend?
    var orbitLink: OrbitLink?
    var exchanging = false
    var idleRequest: Task<(Data, URLResponse), Error>?
    var issued: Turn?
    var inverses: [Int: [HistoryEvent]] = [:]
    private enum Matches {
        case all(before: String, remaining: Int)
        case filtered(ArraySlice<String>)
    }
    private var searches: [String: (Matches, Int)] = [:]
    private let pageSize = 60

    let widgetFile: URL?
    var widgetRefresh: Task<Void, Never>?
    var lastSnapshot: WidgetSnapshot?

    init(folder: URL = .applicationSupportDirectory, widgetFile: URL? = nil) {
        self.widgetFile = widgetFile
        self.folder = folder
        transfers = OrbitMedia(folder: folder)
    }

    func openIfNeeded() throws { _ = try engine() }

    func invalidateRemoteChanges(_ keys: [String]) {
        searches.removeAll()
        inverses.removeAll()
        guard let turn = issued else { return }
        let note = try? rows("SELECT CAST(nid AS TEXT) FROM cards WHERE id=?", [turn.cardID]).first?.first as? String
        if keys.contains("cards:[\(turn.cardID)]") || keys.contains("notes:[\(note ?? "")]") ||
            keys.contains(where: { $0.hasPrefix("templates:") || $0.hasPrefix("notetypes:") || $0.hasPrefix("deck_config:") }) {
            issued = nil
        }
    }

    private func engine() throws -> Backend {
        if let backend { return backend }
        try FileManager.default.createDirectory(at: media, withIntermediateDirectories: true)
        let handle = try Backend()
        _ = try handle.data("OpenCollection", [
            "collectionPath": folder.appending(path: "collection.anki2").path,
            "mediaFolderPath": media.path, "mediaDbPath": media.path + ".db2"
        ])
        if let link = try OrbitLink.read(folder) {
            _ = try handle.data("OrbitSync", ["action": "enable", "key": link.key])
            orbitLink = link
        }
        backend = handle
        return handle
    }

    @discardableResult
    func call(_ method: String, _ input: Object = [:]) throws -> Object {
        let data = try engine().data(method, input)
        if let idleRequest, method != "OrbitSync",
           (try? rows("SELECT 1 FROM orbit_outbox LIMIT 1", []).isEmpty) == false {
            idleRequest.cancel()
        }
        guard let object = try JSONSerialization.jsonObject(with: data) as? Object else {
            throw OrbitError("Invalid response to \(method).")
        }
        return object
    }

    func rows(_ sql: String, _ args: [Any]) throws -> [[Any]] {
        let data = try engine().data("DBCommand", [
            "kind": "query", "sql": sql, "args": args, "first_row_only": false
        ])
        guard let rows = try JSONSerialization.jsonObject(with: data) as? [[Any]] else {
            throw OrbitError("Couldn’t read the collection.")
        }
        return rows
    }

    func decks() throws -> [Deck] {
        struct Tree: Decodable { let children: [Deck] }
        let data = try engine().data("DeckTree", ["now": Int(Date.now.timeIntervalSince1970)])
        return try JSONDecoder().decode(Tree.self, from: data).children
    }

    func library() throws -> Library {
        let tree = try decks()
        let timing = try call("SchedTimingToday")
        let cutoff: String = try timing.read("nextDayAt")
        let today: Int = try timing.read("daysElapsed")
        guard let seconds = Double(cutoff) else { throw OrbitError("Invalid study day.") }
        let end = Date(timeIntervalSince1970: seconds)
        let calendar = Calendar.current
        var days = (-7 ... -1).compactMap { offset in
            calendar.date(byAdding: .day, value: offset, to: end).map { Day(date: $0) }
        }
        // Use local calendar boundaries (including DST) and only transfer
        // aggregate counts across the native bridge, regardless of review volume.
        let boundaries = days.map { Int($0.date.timeIntervalSince1970 * 1000) } + [Int(seconds * 1000)]
        for i in days.indices {
            let records = try rows("""
                SELECT ease, count(*), sum(time) FROM revlog
                WHERE id >= ? AND id < ? AND ease BETWEEN 1 AND 4 GROUP BY ease
                """, [boundaries[i], boundaries[i + 1]])
            var milliseconds = 0
            for record in records {
                guard let grade = record[0] as? Int, let count = record[1] as? Int,
                      let time = record[2] as? Int else { continue }
                days[i].ratings[grade - 1] = count
                milliseconds += time
            }
            days[i].seconds = milliseconds / 1000
        }
        // Keep the date buckets aligned with packages/collection/src/native/forecast-search.ts.
        // Anki's DB proxy clears undo for statements that don't start with SELECT.
        let schedule = try rows("""
            SELECT day, count(*) FROM (
              SELECT queue, CASE WHEN due > 1000000000 THEN CAST((due - ?) / 86400 AS INTEGER)
                ELSE due - ? END AS day FROM (
                  SELECT queue, CASE WHEN odid != 0 THEN odue ELSE due END AS due
                  FROM cards WHERE type != 0 AND queue != -1
                )
            ) WHERE day BETWEEN 0 AND 6
              AND (day > 0 OR queue NOT IN (-2, -3)) GROUP BY day
            """, [Int(seconds), today])
        var forecast = Array(repeating: 0, count: 7)
        for row in schedule {
            if let day = row[0] as? Int, let n = row[1] as? Int { forecast[day] = n }
        }
        let library = Library(decks: tree, days: days, forecast: forecast)
        publishWidgets(library, nextDay: end)
        return library
    }

    @discardableResult
    func saveDeck(_ name: String, id: String? = nil) throws -> String {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard name.count <= 256, name.components(separatedBy: "::").allSatisfy({
            !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }) else { throw OrbitError("Enter a valid deck name.") }
        let names: [Object] = try call("GetDeckNames", ["includeFiltered": true]).read("entries")
        if names.contains(where: {
            ($0["name"] as? String)?.caseInsensitiveCompare(name) == .orderedSame && $0["id"] as? String != id
        }) { throw OrbitError("A deck with this name already exists.") }
        if let id {
            try call("RenameDeck", ["deckId": id, "newName": name])
            return id
        }
        var deck = try call("NewDeck")
        deck["name"] = name
        return try call("AddDeck", deck).read("id")
    }

    func deleteDeck(_ id: String) throws {
        try call("RemoveDecks", ["dids": [id]])
        widgetsChanged()
    }

    func deleteNote(_ id: String) throws {
        try call("RemoveNotes", ["noteIds": [id]])
        widgetsChanged()
    }

    func save(_ draft: NoteDraft) throws {
        var note: Object
        if let id = draft.id {
            note = try call("GetNote", ["nid": id])
            note["fields"] = draft.fields
        } else {
            let type: String = try call("GetNotetypeIdByName", ["val": "Basic"]).read("ntid")
            note = try call("NewNote", ["ntid": type])
            note["fields"] = draft.fields.map { $0.htmlEscaped }
        }
        guard draft.fields.allSatisfy({ !$0.contains("\0") && !$0.contains("\u{1f}") }) else {
            throw OrbitError("Remove unsupported control characters.")
        }
        note["tags"] = draft.tags.split(whereSeparator: \.isWhitespace).map(String.init)
        let state: String = try call("NoteFieldsCheck", note).read("state")
        guard ["NORMAL", "DUPLICATE"].contains(state) else {
            throw OrbitError("Check the first field and any cloze deletions.")
        }
        if draft.id == nil {
            try call("AddNote", ["note": note, "deckId": draft.deckID])
        } else {
            try call("UpdateNotes", ["notes": [note]])
        }
        widgetsChanged()
    }

    func sampleDeck() throws {
        let id = try saveDeck("Astronomy")
        let pairs = [
            ("Which planet has the shortest day?", "Jupiter. It turns once in about 10 hours."),
            ("What causes the seasons on Earth?", "The tilt of Earth’s axis as it orbits the Sun."),
            ("What is a light-year?", "The distance light travels in a year."),
            ("Which planet is closest to the Sun?", "Mercury."),
            ("Which galaxy contains our solar system?", "The Milky Way."),
            ("What keeps the Moon in orbit around Earth?", "Gravity.")
        ]
        for (front, back) in pairs {
            try save(NoteDraft(deckID: id, fields: [front, back], tags: "astronomy"))
        }
    }

    func importDeck(_ file: URL, keepScheduling: Bool) throws -> String {
        let granted = file.startAccessingSecurityScopedResource()
        defer { if granted { file.stopAccessingSecurityScopedResource() } }
        guard file.pathExtension.lowercased() == "apkg" else {
            throw OrbitError("Choose an Anki deck package (.apkg).")
        }
        let log: Object = try call("ImportAnkiPackage", [
            "packagePath": file.path,
            "options": ["withScheduling": keepScheduling, "withDeckConfigs": true,
                        "updateNotes": 2, "updateNotetypes": 2]
        ]).read("log")
        widgetsChanged()
        let added: [Any] = try log.read("new")
        if orbitLink != nil { Task { await transfers.wake() } }
        let skipped = ["duplicate", "conflicting", "firstFieldMatch"].reduce(0) {
            $0 + ((log[$1] as? [Any])?.count ?? 0)
        }
        return "\(added.count) notes added, \(skipped) skipped."
    }

    func exportDeck(_ deckID: String) throws -> URL {
        guard let deck = try decks().flatMap(\.branch).first(where: { $0.id == deckID }) else {
            throw OrbitError("Deck not found.")
        }
        let dir = URL.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appending(path: deck.name.replacingOccurrences(of: "/", with: "-") + ".apkg")
        try call("ExportAnkiPackage", [
            "outPath": url.path,
            "options": ["withScheduling": true, "withDeckConfigs": true, "withMedia": true],
            "limit": ["deckId": deck.id]
        ])
        return url
    }
}

extension Collection {
    // Keep filtered ID snapshots here, scoped to the focused search. For the
    // default view the last primary key is enough to fetch each successive page.
    func browse(_ text: String, scope: String, deckID: String?) throws -> CardPage {
        let token = UUID().uuidString
        if text.isEmpty && scope.isEmpty && deckID == nil {
            let total = try rows("SELECT count(*) FROM cards", []).first?.first as? Int ?? 0
            return try allCards(before: nil, remaining: total, total: total, token: token)
        }
        let ids = try search(text, scope: scope, deckID: deckID)
        return try filteredCards(ids[...], total: ids.count, token: token)
    }

    func more(_ token: String) throws -> CardPage {
        guard let (matches, total) = searches[token] else {
            throw OrbitError("This search has ended.")
        }
        switch matches {
        case let .all(before, remaining):
            return try allCards(before: before, remaining: remaining, total: total, token: token)
        case let .filtered(ids):
            return try filteredCards(ids, total: total, token: token)
        }
    }

    func endSearch(_ token: String) {
        searches[token] = nil
    }

    private func allCards(before: String?, remaining: Int, total: Int, token: String) throws -> CardPage {
        let found = try rows("SELECT id FROM cards " + (before == nil ? "" : "WHERE id < ? ") +
                             "ORDER BY id DESC LIMIT ?", before.map { [$0, pageSize] } ?? [pageSize])
        let ids = found.compactMap { ($0[0] as? Int).map(String.init) }
        let result = try page(ids)
        if let last = ids.last, remaining > ids.count {
            searches[token] = (.all(before: last, remaining: remaining - ids.count), total)
        } else {
            endSearch(token)
        }
        return CardPage(rows: result, total: total, cursor: searches[token] == nil ? nil : token)
    }

    private func filteredCards(_ ids: ArraySlice<String>, total: Int, token: String) throws -> CardPage {
        let result = try page(Array(ids.prefix(pageSize)))
        let rest = ids.dropFirst(pageSize)
        searches[token] = rest.isEmpty ? nil : (.filtered(rest), total)
        return CardPage(rows: result, total: total, cursor: rest.isEmpty ? nil : token)
    }

    // Read the catalogs, not the first page of cards. Parent tags can match
    // a whole branch even when no note carries the parent by itself.
    func filterValues(_ field: String) throws -> [String] {
        let sql: String
        switch field {
        case "deck": sql = "SELECT name FROM decks"
        case "tag": sql = "SELECT tag FROM tags"
        case "note": sql = "SELECT name FROM notetypes"
        case "card": sql = "SELECT name FROM templates"
        default: throw OrbitError("Unknown filter field.")
        }
        var names: [String: String] = [:]
        for row in try rows(sql, []) {
            guard var name = row.first as? String else { continue }
            if field == "deck" { name = name.replacingOccurrences(of: "\u{1f}", with: "::") }
            names[name.lowercased()] = name
            if field == "tag" {
                while let separator = name.range(of: "::", options: .backwards) {
                    name = String(name[..<separator.lowerBound])
                    names[name.lowercased()] = name
                }
            }
        }
        return names.values.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    func search(_ text: String, scope: String, deckID: String?) throws -> [String] {
        var nodes: [Object] = [text, scope].filter { !$0.isEmpty }.map { ["parsableText": $0] }
        if let deckID { nodes.append(["deck": try call("GetDeck", ["did": deckID]).read("name") as String]) }
        let query: String = nodes.isEmpty ? "" : try call("BuildSearchString", [
            "group": ["nodes": nodes, "joiner": "AND"]
        ]).read("val")
        return try call("SearchCards", ["search": query, "order": ["custom": "c.id desc"]]).read("ids")
    }

    func page(_ ids: [String]) throws -> [CardRow] {
        guard !ids.isEmpty else { return [] }
        let params = Array(repeating: "?", count: ids.count).joined(separator: ",")
        return try rows("""
            SELECT c.id, d.name, CASE WHEN instr(n.flds,char(31)) > 0
              THEN substr(n.flds,1,instr(n.flds,char(31))-1) ELSE n.flds END, n.tags, c.queue FROM cards c
            JOIN notes n ON n.id=c.nid JOIN decks d ON d.id=c.did
            WHERE c.id IN (\(params)) ORDER BY c.id DESC
            """, ids).compactMap { row in
            guard let id = row[0] as? Int, let deck = row[1] as? String,
                  let first = row[2] as? String, let tags = row[3] as? String else { return nil }
            let title: String = try call("StripHtml", ["text": first, "mode": "PRESERVE_MEDIA_FILENAMES"]).read("val")
            return CardRow(id: String(id), deck: deck.replacingOccurrences(of: "\u{1f}", with: " › "),
                           title: title.isEmpty ? "Untitled card" : title,
                           marked: tags.lowercased().split(separator: " ").contains("marked"), queue: row[4] as? Int ?? 0)
        }
    }

    func detail(_ id: String) throws -> CardDetail {
        let card = try call("GetCard", ["cid": id])
        let nid: String = try card.read("noteId")
        let note = try call("GetNote", ["nid": nid])
        let type: String = try note.read("notetypeId")
        let tags: [String] = try note.read("tags")
        let draft = try NoteDraft(id: nid, deckID: card.read("deckId"),
                                  labels: call("GetFieldNames", ["ntid": type]).read("vals"),
                                  fields: note.read("fields"), tags: tags.joined(separator: " "))
        let history = try rows("""
            SELECT id, ease, time FROM revlog WHERE cid = ? ORDER BY id DESC LIMIT 30
            """, [id]).compactMap { row -> ReviewEntry? in
                guard let time = row[0] as? Int, let ease = row[1] as? Int,
                      let ms = row[2] as? Int else { return nil }
                return ReviewEntry(timestamp: time, rating: ease, milliseconds: ms)
            }
        let deck = try call("GetDeck", ["did": draft.deckID])
        let names = try rows("""
            SELECT n.name, t.name FROM notetypes n JOIN templates t ON n.id=t.ntid
            JOIN cards c ON c.id=? WHERE n.id=? AND (t.ord=c.ord OR t.ord=0)
            ORDER BY t.ord DESC LIMIT 1
            """, [id, type]).first
        return try CardDetail(face: render(id), draft: draft,
                              noteType: names?[0] as? String, template: names?[1] as? String,
                              reviews: card.read("reps"),
                              queue: card.read("queue"), interval: card.read("interval"),
                              lapses: card.read("lapses"), deck: deck.read("name"), history: history)
    }

    private func render(_ id: String) throws -> Face {
        let result = try call("RenderExistingCard", ["cardId": id])
        func content(_ key: String) throws -> String {
            let nodes: [Object] = try result.read(key)
            return try nodes.map { try $0.read("text") as String }.joined()
        }
        return try Face(front: content("questionNodes"), back: content("answerNodes"),
                        css: result.read("css"), media: media)
    }

    private func queue() throws -> (Object, [Int])? {
        let result = try call("GetQueuedCards", ["fetchLimit": 1])
        let cards: [Object] = try result.read("cards")
        guard let top = cards.first else { return nil }
        let count: [Int] = try ["newCount", "learningCount", "reviewCount"].map {
            try result.read($0)
        }
        return (top, count)
    }

    func next(_ deckID: String) throws -> Turn? {
        issued = nil
        if try call("GetCurrentDeck")["id"] as? String != deckID {
            try call("SetCurrentDeck", ["did": deckID])
        }
        guard let (top, count) = try queue() else { return nil }
        let card: Object = try top.read("card")
        let id: String = try card.read("id")
        let context: Object = try top.read("context")
        let intervals: [String] = try call("DescribeNextStates", top.read("states")).read("vals")
        guard intervals.count == 4 else { throw OrbitError("Missing review intervals.") }
        let turn = try Turn(cardID: id, deckName: context.read("deckName"), face: render(id),
                            remaining: count.reduce(0, +), counts: count, intervals: intervals)
        issued = turn
        return turn
    }

    func grade(_ token: UUID, _ grade: Grade) throws {
        guard let turn = issued, turn.id == token, let (top, _) = try queue(),
              let card = top["card"] as? Object, card["id"] as? String == turn.cardID else {
            throw OrbitError("This card has changed. Reopen the deck.")
        }
        let states: Object = try top.read("states")
        var current: Object = try states.read("current")
        current["customData"] = card["customData"]
        let elapsed = turn.started.duration(to: .now).components
        let ms = elapsed.seconds * 1000 + elapsed.attoseconds / 1_000_000_000_000_000
        let previous = (card["reps"] as? Int) ?? 0
        try call("AnswerCard", [
            "cardId": turn.cardID, "currentState": current,
            "newState": try states.read(grade.rawValue) as Object, "rating": grade.rawValue.uppercased(),
            "answeredAtMillis": String(Int(Date.now.timeIntervalSince1970 * 1000)),
            "millisecondsTaken": min(ms, 60_000)
        ])
        if let ref = try? studyCards(ids: [turn.cardID]).first?.ref,
           let step = try? call("GetUndoStatus")["lastStep"] as? Int {
            try? record([HistoryEvent(ref: ref, field: "Reviews", before: String(previous),
                                      after: String(previous + 1), source: grade.rawValue.capitalized)], step: step)
        }
        issued = nil
        widgetsChanged()
    }

    func undo() throws {
        let result = try call("Undo")
        if let step = result["counter"] as? Int { recordUndo(step) }
        issued = nil
        widgetsChanged()
    }
}

extension String {
    var htmlEscaped: String {
        replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
            .replacingOccurrences(of: "\n", with: "<br>")
    }
}
