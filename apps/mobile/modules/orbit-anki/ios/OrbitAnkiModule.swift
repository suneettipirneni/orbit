// The bridge is the boundary between the shared TypeScript client and
// the phone's private database. JS asks for one action at a time. Swift
// returns a result or a progress report. The collection key stays here.
//
//   tap Good -> grade(token) -> local save -> next question
//                                   |
//                             encrypted queue
//                                   |
//   shared client -> orbitPending -> orbitRequest -> orbitApply -> status
//
// The grade promise finishes after the local save. Awaiting sync
// inside grade would make each answer wait for the network. See the
// adapter in apps/mobile/src/sync.ts for the two independent loops.

import ExpoModulesCore
import Foundation

private func json<T: Encodable>(_ value: T) throws -> String {
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .millisecondsSince1970
    return try String(decoding: encoder.encode(value), as: UTF8.self)
}

public final class OrbitAnkiModule: Module {
    private lazy var collection = OrbitProfile.open(wakeSync: { [weak self] event in
        self?.sendEvent(event, [:])
    }) { [weak self] batch in
        self?.sendEvent("onTablesChanged", batch)
    }

    private lazy var watch = WatchCompanion(collection: collection)

    public func definition() -> ModuleDefinition {
        Name("OrbitAnki")
        Events("onTablesChanged", "onCollectionWake", "onMediaWake", "onWatchReview", "onWatchPair", "onHomeReview")
        View(CardSearchView.self) {
            Events("onSearch")
            Prop("value") { (view: CardSearchView, value: SearchValue) in
                view.apply(value)
            }
        }
        View(ReviewKeysView.self) {
            Events("onShortcut")
            Prop("presentation") { (view: ReviewKeysView, value: String) in
                view.presentation = value
            }
        }
        let db = collection
        let companion = watch
        OnCreate {
            companion.activate()
            DispatchQueue.main.async {
                ReviewActivity.reset()
                HomeReview.reset()
            }
        }
        Function("approveWatch") { (id: String) in
            Task { @MainActor in companion.approve(id) }
        }
        AsyncFunction("watchPresentation") { [weak self] (token: String?, revealed: Bool, busy: Bool, nearby: Bool) async in
            let frame = token.flatMap(UUID.init(uuidString:)).map {
                RemoteFrame(id: $0, action: busy ? .idle : revealed ? .answer : .question)
            }
            await db.setPhoneReview(frame) { [weak self] press in
                self?.sendEvent("onWatchReview", [
                    "token": press.id.uuidString.lowercased(), "action": press.action.rating?.rawValue ?? "reveal"
                ])
            }
            companion.notifyWatch()
            await companion.advertise(nearby ? frame : nil) { [weak self] id in
                self?.sendEvent("onWatchPair", ["id": id])
            }
        }
        Function("reviewActivity") { (id: String, reviewed: Int, remaining: Int) in
            DispatchQueue.main.async {
                ReviewActivity.set(id: id, reviewed: reviewed, remaining: remaining)
            }
        }

        Function("homeReview") { [weak self] (activity: String, state: String?) in
            DispatchQueue.main.async { [weak self] in
                HomeReview.update(activity: activity, json: state, db: db) { [weak self] event in
                    self?.sendEvent("onHomeReview", event)
                }
            }
        }
        // Keep the profile chooser available if the selected copy needs
        // repair. The user can still switch explicitly to the original.
        Function("hasOrbitProfile") { OrbitProfile.installed || OrbitProfile.selected }
        Function("orbitAccountOrigin") { () throws -> String? in
            try OrbitLink.read(OrbitPairing.paired)?.accountOrigin
        }
        Function("selectOrbitProfile") { (paired: Bool) throws in
            try OrbitProfile.choose(paired)
        }
        Function("needsOrbitRecovery") { () throws -> Bool in
            guard OrbitProfile.installed else { return false }
            return try LinkRecovery.missingAccount(in: OrbitPairing.paired) != nil
        }
        AsyncFunction("recoverOrbit") { (source: String) async throws in
            try await OrbitPairing.shared.recover(Data(source.utf8))
            try OrbitProfile.choose(true)
        }
        // The next-launch preference can change while a review is open.
        // Only the actor's actual folder tells us which database is live.
        Function("canRotateOrbit") { db.folder == URL.applicationSupportDirectory }
        let pairing = OrbitPairing.shared
        AsyncFunction("prepareOrbitSnapshot") { (mode: String, source: String) async throws -> String in
            if mode == "pair" { return try await json(pairing.prepare(Data(source.utf8))) }
            guard db.folder == URL.applicationSupportDirectory, mode == "rotate" || mode == "rebuild" else {
                throw OrbitError("Open your original local collection first.")
            }
            let invite = Data(source.utf8)
            return try await json(pairing.prepare(invite, mode: mode == "rotate" ? .rotate : .rebuild))
        }
        AsyncFunction("orbitSnapshotRequest") { (id: String, headers: [String: String], body: String) async throws -> Object in
            let reply = try await pairing.request(id, headers: headers, body: body)
            return ["status": reply.status, "headers": reply.headers, "body": String(decoding: reply.body, as: UTF8.self)]
        }
        AsyncFunction("orbitSnapshotPending") { (id: String) async throws -> String in
            try await pairing.recovery(id, .pending)
        }
        AsyncFunction("orbitSnapshotStatus") { (id: String) async throws -> String in
            try await pairing.recovery(id, .status)
        }
        AsyncFunction("orbitSnapshotApply") { (id: String, entries: String) async throws -> String in
            try await pairing.recovery(id, .apply, entries)
        }
        AsyncFunction("finishOrbitSnapshot") { (id: String, publish: Bool) async throws in
            try await pairing.finish(id, publish: publish)
            if publish { try OrbitProfile.choose(true) }
        }
        Function("ownsOrbit") { (try? Enrollment.read(OrbitPairing.paired)) != nil }
        AsyncFunction("pairingMaterial") { (renew: Bool) throws -> String in
            try EnrollmentStage.material(renew: renew)
        }
        Constant("orbitEnrollmentDirectory") { EnrollmentStage.root.absoluteString }
        AsyncFunction("stageOrbit") { (endpoint: String, nonce: String, resume: Bool) async throws in
            guard db.folder == URL.applicationSupportDirectory, !OrbitProfile.installed,
                  let url = URL(string: endpoint), OrbitLink.hosted(url), OrbitLink.validID(nonce) else {
                throw OrbitError("Open your local collection first.")
            }
            guard FileManager.default.fileExists(atPath: EnrollmentStage.pending.path) == resume else {
                throw OrbitError("The staged enrollment changed. Retry setup.")
            }
            if resume {
                guard try String(contentsOf: EnrollmentStage.pending, encoding: .utf8) == nonce,
                      try OrbitLink.read(EnrollmentStage.profile)?.url == url else {
                    throw OrbitError("Sign in with the account that started setup.")
                }
                return
            }
            try EnrollmentStage.discard()
            try await db.prepareEnrollment(url, in: EnrollmentStage.root)
        }
        AsyncFunction("publishingOrbit") { (nonce: String) throws in
            try Data(nonce.utf8).write(to: EnrollmentStage.pending, options: .atomic)
        }
        AsyncFunction("finishOrbit") { () throws in
            try FileManager.default.moveItem(at: EnrollmentStage.profile, to: OrbitPairing.paired)
            try OrbitProfile.choose(true)
            try? FileManager.default.removeItem(at: EnrollmentStage.root)
        }
        // Status reads use disk alone. The first library view can show
        // "2 changes saved" in airplane mode after a cold start. The
        // shared client can wait for the relay independently. A null
        // status means this profile has no link.
        AsyncFunction("orbitPause") { (paused: Bool?) async throws -> Bool? in
            try await db.orbitPause(paused)
        }
        AsyncFunction("orbitMediaStatus") { () async throws -> String in
            try await db.transfers.localStatus(owner: db)
        }
        AsyncFunction("orbitMediaJournal") { (payload: String) async throws -> String in
            try await db.transfers.journal(payload, owner: db)
        }
        AsyncFunction("exportMediaConflict") { (cursor: Int, digest: String) async throws -> String in
            try await db.transfers.exportConflict(cursor: cursor, digest: digest, owner: db).absoluteString
        }
        AsyncFunction("orbitLocalStatus") { () async throws -> String in
            try await db.orbitLocalStatus()
        }
        AsyncFunction("orbitJournal") { (payload: String) async throws -> String in
            try await db.orbitJournal(payload)
        }
        AsyncFunction("orbitEndpoint") { () async throws -> String in
            try await db.relayEndpoint()
        }
        AsyncFunction("orbitRequest") { (id: Int, url: String, headers: [String: String], body: String?) async throws -> Object in
            let reply = try await db.relayRequest(id, url: url, headers: headers, body: body)
            let binary = body == nil || reply.headers["Orbit-Seed"] != nil
            return ["status": reply.status, "headers": reply.headers,
                    "body": binary ? reply.body as Any : String(decoding: reply.body, as: UTF8.self)]
        }
        Function("cancelOrbitRequest") { (id: Int) in
            Task { await db.cancelRelay(id) }
        }
        AsyncFunction("orbitPending") { (limit: Int, after: String?) async throws -> String in
            try await db.pendingPage(limit, after: after)
        }
        AsyncFunction("orbitApply") { (entries: String) async throws -> String in
            try await db.applyEntries(entries)
        }
        AsyncFunction("orbitMediaPlan") { () async throws -> String in
            try await db.transfers.plan(owner: db)
        }
        AsyncFunction("orbitMediaSeed") { (id: String, bytes: Data?) async throws -> String in
            try await db.transfers.seed(owner: db, id: id, bytes: bytes)
        }
        OnAppEntersBackground {
            Task { await db.flushWidgets() }
            Task { @MainActor in HomeReview.checkInstallation() }
        }
        OnAppEntersForeground { Task { await db.flushWidgets() } }

        Constant("studyMedia") { db.folder.appending(path: "collection.media").absoluteString }
        AsyncFunction("study") { (input: String) async throws -> String in
            try await db.study(input)
        }
        AsyncFunction("importDeck") { (uri: String, scheduling: Bool) async throws -> String in
            guard let file = URL(string: uri), file.isFileURL else { throw OrbitError("Choose a local deck file.") }
            return try await db.importDeck(file, keepScheduling: scheduling)
        }
        AsyncFunction("exportDeck") { (id: String) async throws -> String in
            try await db.exportDeck(id).absoluteString
        }
        AsyncFunction("reviewMediaReady") { (names: [String]) async -> Bool in
            db.reviewMediaReady(names)
        }
    }
}
