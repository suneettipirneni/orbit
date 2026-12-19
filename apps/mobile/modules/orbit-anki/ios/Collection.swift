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
    let wakeSync: @Sendable (String) -> Void

    // Deck identifiers can be reused across collections and launches.
    let watchLibrary = UUID()
    var sendWatchToday: (@Sendable (WatchToday) -> Void)?
    var watchToken: String?
    var phoneFrame: RemoteFrame?
    var phonePage: String? {
        didSet { watchImage = nil }
    }
    var watchImage: WatchFaceImage?
    var remotePress: (@Sendable (RemoteFrame) -> Void)?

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

    func openIfNeeded() throws { _ = try engine() }

    // Rust retires stale presentations in the same command as replay.
    // Refresh private history and WidgetKit before releasing the owner.
    func commitRemote(_ request: Object) throws -> String {
        let bytes = try data("OrbitProfile", request)
        struct Receipt: Decodable { let changed: [String]? }
        let receipt = try JSONDecoder().decode(Receipt?.self, from: bytes)
        if receipt?.changed?.isEmpty == false {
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
        backend = handle
        return handle
    }

    // Even a failed call can follow a committed save. Drain the core's
    // notifications without turning a delivery failure into a second grade.
    func data(_ method: StaticString, _ input: Object) throws -> Data {
        let handle = try engine()
        defer {
            if var batch = try? handle.changedTables() {
                if batch.removeValue(forKey: "wake") as? Bool == true { wakeSync("onCollectionWake") }
                if let names = batch["tables"] as? [String], !names.isEmpty { tablesChanged(batch) }
            }
        }
        return try handle.data(method, input)
    }

    @discardableResult
    func call(_ method: StaticString, _ input: Object = [:]) throws -> Object {
        let reply = try data(method, input)
        guard let object = try JSONSerialization.jsonObject(with: reply) as? Object else {
            throw OrbitError("Invalid response to \(method).")
        }
        return object
    }

    // The host binds the pairing state. Rust decides which native
    // notifications a successful command needs, including media priority.
    func study(_ payload: String) throws -> String {
        guard let input = try JSONSerialization.jsonObject(with: Data(payload.utf8)) as? Object else {
            throw OrbitError("Invalid study request.")
        }
        return try phoneStudy(input)
    }

    // The phone UI and Home Screen widget share one review and Watch mirror.
    func phoneStudy(_ input: Object) throws -> String {
        let result = try studyResult(input)
        // Keep the existing render in memory while the phone owns the turn.
        // A wrist glance must never issue another next command or reset its timer.
        if let command = input["command"] as? Object, let op = command["op"] as? String,
           op == "next" || op == "refresh" {
            phonePage = result
            watchToken = nil
        }
        return result
    }

    private func studyResult(_ input: Object) throws -> String {
        try openIfNeeded()
        let reply = try call("OrbitProfile", ["action": "study", "input": input, "paired": orbitLink != nil])
        let effects: Object = try reply.read("effects")
        if let texts = effects["priority"] as? [String] { transfers.prioritize(texts) }
        if let tables = effects["tables"] as? [String], !tables.isEmpty { tablesChanged(["tables": tables]) }
        if effects["widgets"] as? Bool == true { widgetsChanged() }
        if effects["media"] as? Bool == true { Task { await transfers.wake() } }
        return try reply.read("result")
    }

    func studyData(_ input: Object) throws -> Data {
        try Data(studyResult(input).utf8)
    }

    func importDeck(_ file: URL, keepScheduling: Bool) throws -> String {
        let granted = file.startAccessingSecurityScopedResource()
        defer { if granted { file.stopAccessingSecurityScopedResource() } }
        let result = try data("OrbitProfile", [
            "action": "importDeck", "file": file.path, "scheduling": keepScheduling
        ])
        widgetsChanged()
        if orbitLink != nil { Task { await transfers.wake() } }
        return String(decoding: result, as: UTF8.self)
    }

    func exportDeck(_ deckID: String) throws -> URL {
        let path: String = try call("OrbitProfile", [
            "action": "exportDeck", "id": deckID, "directory": URL.cachesDirectory.path
        ]).read("path")
        return URL(fileURLWithPath: path)
    }
}
