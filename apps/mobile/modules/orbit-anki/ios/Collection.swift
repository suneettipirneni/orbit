// A Collection actor owns one open database for its lifetime. An actor
// runs one synchronous piece of work at a time. While a sync request
// awaits a reply, this same actor can read a card or save another answer.
//
//   network       send A -------- waiting -------- receive positions 41..52
//   actor         read A    grade B    read card   apply 41..44    grade C
//
// The wait is outside the database transaction. When replay resumes,
// inspect the current card again. An earlier answer can have changed it.
import Foundation

actor Collection {
    let folder: URL
    let transfers: OrbitMedia
    private var media: URL { folder.appending(path: "collection.media") }
    private let requiresPairing: Bool
    private var backend: Backend?
    let tablesChanged: @Sendable (Object) -> Void
    var orbitLink: OrbitLink?
    private var shelfImportPending = false
    var checkedLegacyHistory = false
    var exchanging = false
    var orbitUploads = RelayUploadWindow()
    var orbitReadAhead = RelayReadAhead()
    var orbitWindow = 64
    var orbitEncoded = false
    var idleRequest: Task<(Data, URLResponse), Error>?
    var issued: Turn?
    var reviewSession: ReviewSession?
    // A single page can yield across several local grades. Remember if
    // any committed prefix required a new review read, even across yields.
    private(set) var reviewRevision: UInt64 = 0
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

    init(folder: URL = .applicationSupportDirectory, widgetFile: URL? = nil, requiresPairing: Bool = false,
         tablesChanged: @escaping @Sendable (Object) -> Void = { _ in }) {
        self.tablesChanged = tablesChanged
        self.requiresPairing = requiresPairing
        self.widgetFile = widgetFile
        self.folder = folder
        transfers = OrbitMedia(folder: folder)
    }

    func openIfNeeded() throws { _ = try engine() }

    func invalidateRemoteChanges(_ keys: [String], queueUnchanged: Bool = false) {
        searches.removeAll()
        // Preserve Time Machine entries only for surviving local ratings.
        if !inverses.isEmpty {
            let retained = Set((try? reviewSteps()) ?? [])
            inverses = inverses.filter { retained.contains($0.key) }
        }
        let previous = issued?.id
        invalidateReview(keys)
        if !queueUnchanged || previous != issued?.id { reviewRevision &+= 1 }
    }

    private func engine() throws -> Backend {
        if let backend { return backend }
        // Publish the handle only after checking the profile and enabling
        // the outbox. A retry after repair must start with a fresh handle.
        let handle = try Backend()
        if let link = try handle.openProfile(in: folder, requiresPairing: requiresPairing) {
            // Import valid shelves eagerly so another device sees the sets
            // even if the user only studies here. A legacy file failure
            // belongs to the shelf. Profile and outbox checks above must
            // still succeed before any card can be edited.
            do {
                try importStudyShelf(handle)
            } catch {
                shelfImportPending = true
            }
            orbitLink = link
        }
        _ = try handle.data("OrbitSync", ["action": "observeTables", "rows": true])
        backend = handle
        return handle
    }

    // Every paired set read or write retries a failed import first.
    // Rust commits the sets and receipt together. Until that succeeds,
    // propagate the error instead of presenting an empty, editable shelf.
    func retryShelfImportIfNeeded() throws {
        guard shelfImportPending else { return }
        try perform(importStudyShelf)
        shelfImportPending = false
    }

    // A method name cannot tell us whether a packet was saved. OrbitSync
    // can read a list or edit it, and UPDATE ... RETURNING produces rows
    // just like a SELECT. Let the same Rust outbox answer for every caller.
    //
    //   native call throws  -> leave the poll alone
    //   returns, no packet  -> keep listening for the other device
    //   returns, packet     -> interrupt the poll so the next step uploads
    //
    // Check only while waiting. The actor cannot start a different poll
    // between the commit and this check because neither operation awaits.
    // A failed check must never turn a committed edit into a failed save.
    private func perform<T>(_ command: (Backend) throws -> T) throws -> T {
        let handle = try engine()
        // Even a failed command can follow a committed save (for example
        // when decoding its receipt fails). Rust drains only committed names.
        // Notification failures must never turn a saved grade into a retry.
        defer {
            if let batch = try? handle.changedTables(), let names = batch["tables"] as? [String], !names.isEmpty {
                tablesChanged(batch)
            }
        }
        let result = try command(handle)
        if let idleRequest, !idleRequest.isCancelled, (try? handle.hasPendingChanges()) == true {
            idleRequest.cancel()
        }
        return result
    }

    func data(_ method: StaticString, _ input: Object) throws -> Data {
        try perform { try $0.data(method, input) }
    }

    @discardableResult
    func call(_ method: StaticString, _ input: Object = [:]) throws -> Object {
        let reply = try data(method, input)
        guard let object = try JSONSerialization.jsonObject(with: reply) as? Object else {
            throw OrbitError("Invalid response to \(method).")
        }
        return object
    }

    func rows(_ sql: StaticString, _ args: [Any]) throws -> [[Any]] {
        try perform { try $0.rows(sql, args) }
    }

    // Read the same sanitized dictionaries used by encrypted pairing. Join
    // covers by stable deck ID so renaming a parent preserves its artwork.
    private func libraryItems() throws -> LibraryItems {
        let data = try self.data("OrbitSync", ["action": "libraryItems"])
        return try JSONDecoder().decode(LibraryItems.self, from: data)
    }

    func decks() throws -> [Deck] {
        try decks(with: libraryItems().orbitDeckCovers)
    }

    private func decks(with covers: [String: DeckArt]) throws -> [Deck] {
        struct Tree: Decodable { let children: [Deck] }
        let data = try self.data("DeckTree", ["now": Int(Date.now.timeIntervalSince1970)])
        var tree = try JSONDecoder().decode(Tree.self, from: data).children
        if !covers.isEmpty {
            for index in tree.indices { tree[index].decorate(covers) }
        }
        return tree
    }

    func library() throws -> Library {
        let items = try libraryItems()
        let tree = try decks(with: items.orbitDeckCovers)
        let timing = try call("SchedTimingToday")
        let cutoff: String = try timing.read("nextDayAt")
        let today: Int = try timing.read("daysElapsed")
        guard let seconds = Double(cutoff) else { throw OrbitError("Invalid study day.") }
        let end = Date(timeIntervalSince1970: seconds)
        let calendar = Calendar.current
        // Send the whole week in one call. Calendar arithmetic keeps each
        // study day aligned with the local cutoff across daylight saving.
        let dates = try (-7 ... -1).map { offset in
            guard let date = calendar.date(byAdding: .day, value: offset, to: end) else {
                throw OrbitError("Invalid study day.")
            }
            return date
        }
        struct Totals: Decodable {
            let ratings: [Int]
            let milliseconds: Int
        }
        let boundaries = (dates + [end]).map { Int($0.timeIntervalSince1970 * 1000) }
        let totals = try JSONDecoder().decode([Totals].self, from: data("OrbitSync", [
            "action": "reviewDays", "boundaries": boundaries,
        ]))
        let days = zip(dates, totals).map { date, day in
            Day(date: date, ratings: day.ratings, seconds: day.milliseconds / 1000)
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
        let library = Library(decks: tree, days: days, forecast: forecast,
                              savedSearches: items.savedFilters, flagLabels: items.flagLabels)
        publishWidgets(library, nextDay: end)
        return library
    }

    @discardableResult
    func saveDeck(_ name: String, id: String? = nil, expectedPath: String? = nil,
                  commandID: String? = nil) throws -> String {
        var ticket: EditTicket?
        if let id, let expectedPath, let commandID {
            let edit = try EditTicket.deck(commandID, name: name, deck: id, expected: expectedPath)
            if try savedEdit(edit) { return id }
            ticket = edit
        }
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard name.count <= 256, name.components(separatedBy: "::").allSatisfy({
            !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }) else { throw OrbitError("Enter a valid deck name.") }
        let names: [Object] = try call("GetDeckNames", ["includeFiltered": true]).read("entries")
        // The editor can stay open while a parent deck is renamed on the
        // Mac. Compare the whole path because saving "A::French" after
        // A moved to B could otherwise recreate A.
        if let id, let expectedPath {
            guard let current = names.first(where: { $0["id"] as? String == id })?["name"] as? String else {
                throw OrbitError("This deck was removed. Copy your name before closing the editor.")
            }
            if current == name { return id }
            if current != expectedPath { throw DeckNameChanged(saved: current) }
        }
        if names.contains(where: {
            ($0["name"] as? String)?.caseInsensitiveCompare(name) == .orderedSame && $0["id"] as? String != id
        }) { throw OrbitError("A deck with this name already exists.") }
        if let id {
            try commitEdit(ticket, change: .deck(id: id, name: name))
            return id
        }
        var deck = try call("NewDeck")
        deck["name"] = name
        return try call("AddDeck", deck).read("id")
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
        let found: [[Any]]
        if let before {
            found = try rows("SELECT id FROM cards WHERE id < ? ORDER BY id DESC LIMIT ?", [before, pageSize])
        } else {
            found = try rows("SELECT id FROM cards ORDER BY id DESC LIMIT ?", [pageSize])
        }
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
        let sql: StaticString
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
        // One bound array keeps the statement fixed for every page size.
        // IDs stay decimal strings until SQLite compares them to cards.id.
        let params = String(decoding: try JSONEncoder().encode(ids), as: UTF8.self)
        return try rows("""
            SELECT c.id, d.name, CASE WHEN instr(n.flds,char(31)) > 0
              THEN substr(n.flds,1,instr(n.flds,char(31))-1) ELSE n.flds END, n.tags, c.queue FROM cards c
            JOIN notes n ON n.id=c.nid JOIN decks d ON d.id=c.did
            WHERE c.id IN (SELECT value FROM json_each(?)) ORDER BY c.id DESC
            """, [params]).compactMap { row in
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
        let draft = try editableNote(note, id: nid, deckID: card.read("deckId"))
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

    func render(_ id: String) throws -> Face {
        let result = try call("RenderExistingCard", ["cardId": id])
        func content(_ key: String) throws -> String {
            let nodes: [Object] = try result.read(key)
            return try nodes.map { try $0.read("text") as String }.joined()
        }
        return try Face(front: content("questionNodes"), back: content("answerNodes"),
                        css: result.read("css"), media: media)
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
