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
    private let requiresPairing: Bool
    private var backend: Backend?
    let tablesChanged: @Sendable (Object) -> Void
    var orbitLink: OrbitLink?
    var relayTasks = [Int: Task<RelayReply, Error>]()
    var watchOutbox = false
    let wakeSync: @Sendable (String) -> Void

    let widgetFile: URL?
    var widgetRefresh: Task<Void, Never>?
    var lastSnapshot: WidgetSnapshot?

    init(folder: URL = .applicationSupportDirectory, widgetFile: URL? = nil, requiresPairing: Bool = false,
         tablesChanged: @escaping @Sendable (Object) -> Void = { _ in },
         wakeSync: @escaping @Sendable (String) -> Void = { _ in }) {
        self.wakeSync = wakeSync
        self.tablesChanged = tablesChanged
        self.requiresPairing = requiresPairing
        self.widgetFile = widgetFile
        self.folder = folder
        transfers = OrbitMedia(folder: folder, notify: wakeSync)
    }

    func engineHasPending() throws -> Bool { try engine().hasPendingChanges() }

    func openIfNeeded() throws { _ = try engine() }

    // Rust retires stale presentations in the same command as replay.
    // Refresh private history and WidgetKit before releasing the owner.
    func commitRemote(_ request: Object) throws -> String {
        let bytes = try data("OrbitSync", request)
        struct Receipt: Decodable { let changed: [String]? }
        let receipt = try JSONDecoder().decode(Receipt.self, from: bytes)
        if receipt.changed?.isEmpty == false {
            widgetsChanged()
        }
        return String(decoding: bytes, as: UTF8.self)
    }

    private func engine() throws -> Backend {
        if let backend { return backend }
        // Publish the handle only after checking the profile and enabling
        // the outbox. A retry after repair must start with a fresh handle.
        let handle = try Backend()
        orbitLink = try handle.openProfile(in: folder, requiresPairing: requiresPairing)
        // Only the native owner can bind a private directory to this handle.
        _ = try handle.data("OrbitStudyStorage", ["folder": folder.path, "paired": orbitLink != nil])
        _ = try handle.data("OrbitSync", ["action": "observeTables", "rows": true])
        backend = handle
        return handle
    }

    // A method name cannot tell us whether a packet was saved. OrbitSync
    // can read a list or edit it, and UPDATE ... RETURNING produces rows
    // just like a SELECT. Let the same Rust outbox answer for every caller.
    //
    //   native call throws  -> leave the poll alone
    //   returns, no packet  -> keep listening for the other device
    //   returns, packet     -> interrupt the poll so the next step uploads
    //
    // Arm the watch when Expo reads an empty outbox. This also covers
    // a write between that read and the start of a long poll.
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
        if watchOutbox, (try? handle.hasPendingChanges()) == true {
            watchOutbox = false
            wakeSync("onCollectionWake")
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

    // OrbitStudy is a closed enum in the core. Never forward a caller's
    // method name or SQL through the native bridge.
    func study(_ payload: String) throws -> String {
        guard let input = try JSONSerialization.jsonObject(with: Data(payload.utf8)) as? Object else {
            throw OrbitError("Invalid study request.")
        }
        return String(decoding: try studyData(input), as: UTF8.self)
    }

    func studyData(_ input: Object) throws -> Data {
        try openIfNeeded()
        var request = input
        request["paired"] = orbitLink != nil
        let bytes = try data("OrbitStudy", request)
        switch input["action"] as? String {
        case "review":
            switch (input["command"] as? Object)?["op"] as? String {
            case "next", "refresh":
                var page = try JSONSerialization.jsonObject(with: bytes) as? Object ?? [:]
                if let texts = page.removeValue(forKey: "priority") as? [String] {
                    transfers.prioritize(texts)
                    return try JSONSerialization.data(withJSONObject: page)
                }
            case "grade", "undo":
                tablesChanged(["tables": ["timeline"]])
                widgetsChanged()
            case "bury": widgetsChanged()
            default: break
            }
        case "changeStudyCards", "undoStudyChanges":
            tablesChanged(["tables": ["timeline"]])
            widgetsChanged()
        case "editMembership": tablesChanged(["tables": ["orbit_sets", "timeline"]])
        case "clearHistory": tablesChanged(["tables": ["timeline"]])
        case "submitNote":
            if orbitLink != nil { Task { await transfers.wake() } }
            widgetsChanged()
        case "deletion" where input["revision"] != nil, "submitDeck": widgetsChanged()
        default: break
        }
        return bytes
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
