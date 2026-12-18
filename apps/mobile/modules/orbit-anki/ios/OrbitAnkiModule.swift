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

    public func definition() -> ModuleDefinition {
        Name("OrbitAnki")
        Events("onTablesChanged", "onCollectionWake", "onMediaWake")
        View(CardSearchView.self) {
            Events("onSearch")
            Prop("value") { (view: CardSearchView, value: SearchValue) in
                view.apply(value)
            }
        }
        OnCreate { DispatchQueue.main.async { ReviewActivity.reset() } }
        Function("reviewActivity") { (id: String, reviewed: Int, remaining: Int) in
            DispatchQueue.main.async {
                ReviewActivity.set(id: id, reviewed: reviewed, remaining: remaining)
            }
        }

        let db = collection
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
        AsyncFunction("recoverOrbit") { (uri: String) async throws in
            try await OrbitPairing.shared.recover(OrbitProfile.invitation(uri))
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
            let invite = try OrbitProfile.invitation(source)
            return try await json(pairing.prepare(invite, mode: mode == "rotate" ? .rotate : .rebuild))
        }
        AsyncFunction("orbitSnapshotRequest") { (id: String, headers: [String: String], body: String) async throws -> Object in
            let reply = try await pairing.request(id, headers: headers, body: body)
            return ["status": reply.status, "headers": reply.headers, "body": String(decoding: reply.body, as: UTF8.self)]
        }
        AsyncFunction("orbitSnapshotPending") { (id: String) async throws -> String in
            try await pairing.recoveryStore(id).recoveryPending()
        }
        AsyncFunction("orbitSnapshotStatus") { (id: String) async throws -> String in
            try await pairing.recoveryStore(id).orbitLocalStatus()
        }
        AsyncFunction("orbitSnapshotApply") { (id: String, entries: String) async throws -> String in
            try await pairing.recoveryStore(id).applyEntries(entries)
        }
        AsyncFunction("finishOrbitSnapshot") { (id: String, publish: Bool) async throws in
            try await pairing.finish(id, publish: publish)
            if publish { try OrbitProfile.choose(true) }
        }
        Function("ownsOrbit") { (try? Enrollment.read(OrbitPairing.paired)) != nil }
        AsyncFunction("pairingMaterial") { (renew: Bool) throws -> String in
            try EnrollmentStage.material(renew: renew)
        }
        Function("enrollmentNonce") { () throws -> String in
            if FileManager.default.fileExists(atPath: EnrollmentStage.pending.path) {
                return try String(contentsOf: EnrollmentStage.pending, encoding: .utf8)
            }
            return Enrollment.random()
        }
        AsyncFunction("stageOrbit") { (endpoint: String) async throws -> String in
            guard db.folder == URL.applicationSupportDirectory, !OrbitProfile.installed,
                  let url = URL(string: endpoint), OrbitLink.hosted(url) else { throw OrbitError("Open your local collection first.") }
            let plan = EnrollmentStage.root.appending(path: "plan")
            if FileManager.default.fileExists(atPath: EnrollmentStage.pending.path) {
                guard try OrbitLink.read(EnrollmentStage.profile)?.url == url else {
                    throw OrbitError("Sign in with the account that started setup.")
                }
                return try String(contentsOf: plan, encoding: .utf8)
            }
            try EnrollmentStage.discard()
            let result = try await db.prepareEnrollment(url, in: EnrollmentStage.root)
            try Data(result.utf8).write(to: plan)
            return result
        }
        // Only sealed objects in this staging directory are readable.
        // No app sandbox paths or plaintext database cross the bridge.
        AsyncFunction("orbitObject") { (id: String) throws -> Data in
            guard OrbitLink.validID(id) else { throw OrbitError("Invalid object identifier.") }
            return try Data(contentsOf: EnrollmentStage.root.appending(path: "objects").appending(path: id))
        }
        AsyncFunction("publishingOrbit") { (nonce: String) throws in
            try Data(nonce.utf8).write(to: EnrollmentStage.pending, options: .atomic)
        }
        AsyncFunction("finishOrbit") { () throws in
            try FileManager.default.moveItem(at: EnrollmentStage.profile, to: OrbitPairing.paired)
            try OrbitProfile.choose(true)
            try? FileManager.default.removeItem(at: EnrollmentStage.root)
        }
        AsyncFunction("saveCover") { (id: String, json: String) async throws in
            try await db.saveCover(id, json: json)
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
        AsyncFunction("orbitMediaConflictPage") { (before: Int?, name: String?) async throws -> String in
            try await db.transfers.conflictPage(before: before, name: name, owner: db)
        }
        AsyncFunction("recoverMediaConflict") { (cursor: Int, name: String, digest: String) async throws -> String in
            try await db.transfers.recoverConflict(cursor: cursor, name: name, digest: digest, owner: db)
        }
        AsyncFunction("exportMediaConflict") { (cursor: Int, digest: String) async throws -> String in
            try await db.transfers.exportConflict(cursor: cursor, digest: digest, owner: db).absoluteString
        }
        AsyncFunction("orbitLocalStatus") { () async throws -> String in
            try await db.orbitLocalStatus()
        }
        AsyncFunction("orbitUploadStatus") { (operationId: String) async throws -> String in
            try await db.orbitUploadStatus(operationId)
        }
        AsyncFunction("orbitConflictPage") { (before: Int?, cardId: String?) async throws -> String in
            try await db.orbitConflictPage(before, cardId: cardId)
        }
        AsyncFunction("orbitResolveConflict") { (id: String, version: String, choice: String) async throws -> String in
            try await db.orbitResolveConflict(id, version, choice)
        }
        Function("orbitPack") { (hex: String) throws -> String in
            try RelayEncoding.pack(hex)
        }
        Function("orbitUnpack") { (base64: String) throws -> String in
            try RelayEncoding.unpack(base64)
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
        AsyncFunction("orbitMediaApply") { (cursor: Int, id: String, body: String) async throws -> String in
            try await db.transfers.apply(owner: db, cursor: cursor, id: id, body: body)
        }
        AsyncFunction("orbitMediaPreview") { (head: Int, entries: String, checkpoint: String) async throws -> String in
            try await db.transfers.preview(owner: db, head: head, entries: entries, checkpoint: checkpoint)
        }
        AsyncFunction("orbitMediaSeed") { (id: String, bytes: Data?) async throws -> String in
            try await db.transfers.seed(owner: db, id: id, bytes: bytes)
        }
        OnAppEntersBackground { Task { await db.flushWidgets() } }
        OnAppEntersForeground { Task { await db.flushWidgets() } }

        AsyncFunction("timeMachine") { () async throws -> String in
            try await json(db.history())
        }
        AsyncFunction("clearTimeMachine") { () async throws in
            try await db.clearHistory()
        }
        AsyncFunction("studySets") { (includeRefs: Bool) async throws -> String in
            try await json(db.studySets(includeRefs: includeRefs))
        }
        AsyncFunction("studySet") { (id: String) async throws -> String in
            try await json(db.studySet(id))
        }
        AsyncFunction("studyCards") { (ids: [String], refs: String) async throws -> String in
            let cards = try JSONDecoder().decode([StudyRef].self, from: Data(refs.utf8))
            return try await json(db.studyCards(ids: ids, refs: cards))
        }
        AsyncFunction("updateSet") { (name: String, refs: String, remove: Bool, expectedID: String?) async throws in
            try await db.updateSet(name, refs: JSONDecoder().decode([StudyRef].self, from: Data(refs.utf8)), remove: remove, expectedID: expectedID)
        }
        AsyncFunction("restoreSet") { (id: String, deletedAt: Int) async throws in
            try await db.restoreSet(id, deletedAt: deletedAt)
        }
        AsyncFunction("changeStudyCards") { (changes: String, incoming: Bool) async throws -> Int in
            try await db.changeStudyCards(JSONDecoder().decode([StudyChange].self, from: Data(changes.utf8)), incoming: incoming)
        }
        AsyncFunction("undoStudyChanges") { (step: Int) async throws in
            try await db.undoStudyChanges(step)
        }
        AsyncFunction("libraryItems") { () async throws -> String in
            try await json(db.libraryItems())
        }
        AsyncFunction("studyTiming") { () async throws -> String in
            try await json(db.studyTiming())
        }
        AsyncFunction("reviewDays") { (boundaries: [Int]) async throws -> String in
            try await json(db.reviewDays(boundaries))
        }
        AsyncFunction("scheduledCounts") { (today: Int, cutoff: Int) async throws -> String in
            try await json(db.scheduledCounts(today: today, cutoff: cutoff))
        }
        // The editor may have opened before a remote rename arrived.
        // Pass the name the user actually saw. Returning a comparison
        // keeps their draft on screen so they can choose what to save.
        Function("editTicket") { UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased() }
        AsyncFunction("deckSaved") { (ticket: String, name: String, id: String, expected: String) async throws -> Bool in
            try await db.savedEdit(EditTicket.deck(ticket, name: name, deck: id, expected: expected))
        }
        AsyncFunction("submitDeck") { (name: String, id: String?, expected: String?, ticket: String?) async throws -> String in
            if id != nil && expected == nil { throw OrbitError("Reopen the deck to load its current name.") }
            do {
                let saved = try await db.saveDeck(name, id: id, expectedPath: expected, commandID: ticket)
                return try json(saved)
            } catch let change as DeckNameChanged {
                return try json(change)
            }
        }
        AsyncFunction("deletionPreview") { (kind: String, id: String) async throws -> String in
            guard let target = DeletionTarget(rawValue: kind) else { throw OrbitError("Invalid selection.") }
            return try await json(db.deletionPreview(target, id: id))
        }
        AsyncFunction("confirmDeletion") { (kind: String, id: String, revision: String) async throws in
            guard let target = DeletionTarget(rawValue: kind) else { throw OrbitError("Invalid selection.") }
            try await db.confirmDeletion(target, id: id, revision: revision)
        }
        AsyncFunction("sampleDeck") { () async throws in
            try await db.sampleDeck()
        }
        AsyncFunction("noteSaved") { (ticket: String, draft: String) async throws -> Bool in
            let note = try JSONDecoder().decode(NoteDraft.self, from: Data(draft.utf8))
            return try await db.savedEdit(EditTicket.note(ticket, note))
        }
        AsyncFunction("submitNote") { (draft: String, ticket: String?) async throws -> String in
            do {
                try await db.save(JSONDecoder().decode(NoteDraft.self, from: Data(draft.utf8)), commandID: ticket)
                return "null"
            } catch let comparison as NoteComparison {
                return try json(comparison)
            }
        }
        AsyncFunction("importDeck") { (uri: String, scheduling: Bool) async throws -> String in
            guard let file = URL(string: uri), file.isFileURL else { throw OrbitError("Choose a local deck file.") }
            return try await db.importDeck(file, keepScheduling: scheduling)
        }
        AsyncFunction("exportDeck") { (id: String) async throws -> String in
            try await db.exportDeck(id).absoluteString
        }
        AsyncFunction("decks") { () async throws -> String in
            try await json(db.decks())
        }
        AsyncFunction("matchingCards") { (query: String) async throws -> [String] in
            try await db.search(query, scope: "", deckID: nil)
        }
        AsyncFunction("filterValues") { (field: String) async throws -> [String] in
            try await db.filterValues(field)
        }
        AsyncFunction("browse") { (text: String, scope: String, deck: String?) async throws -> String in
            try await json(db.browse(text, scope: scope, deckID: deck))
        }
        AsyncFunction("more") { (cursor: String) async throws -> String in
            try await json(db.more(cursor))
        }
        AsyncFunction("endSearch") { (cursor: String) async in
            await db.endSearch(cursor)
        }
        AsyncFunction("detail") { (id: String) async throws -> String in
            try await json(db.detail(id))
        }
        AsyncFunction("next") { (deck: String) async throws -> String in
            try await json(db.next(deck))
        }
        AsyncFunction("refreshReview") { (deck: String, token: String?, session: String) async throws -> String in
            try await json(db.refreshReview(deck, preserving: token.flatMap { UUID(uuidString: $0) },
                                            session: session))
        }
        AsyncFunction("reviewMediaReady") { (names: [String]) async -> Bool in
            db.reviewMediaReady(names)
        }
        AsyncFunction("buryReview") { (token: String) async throws in
            guard let uuid = UUID(uuidString: token) else { throw OrbitError("Invalid review.") }
            try await db.buryReview(uuid)
        }
        // A token names one showing of a question. Even if the same
        // card appears again in a minute, a late tap from the previous
        // showing must never count as the answer to that new turn.
        AsyncFunction("grade") { (token: String, rating: String, session: String) async throws -> [Int] in
            guard let uuid = UUID(uuidString: token), let grade = Grade(rawValue: rating) else {
                throw OrbitError("Invalid rating.")
            }
            return try await db.grade(uuid, grade, session: session)
        }
        AsyncFunction("gradeResult") { (token: String, rating: String, session: String) async throws -> [Int]? in
            guard let uuid = UUID(uuidString: token), let grade = Grade(rawValue: rating) else {
                throw OrbitError("Invalid rating.")
            }
            return try await db.gradeResult(uuid, grade, session: session)
        }
        AsyncFunction("undoReview") { (step: Int) async throws in
            try await db.undoReview(step)
        }
    }
}
