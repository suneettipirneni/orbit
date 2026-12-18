import Foundation
import Testing
@testable import OrbitAnki

struct Envelope: Decodable, Sendable {
    let id: String
    let body: String
}

extension Collection {
    func applyOrbit(_ cursor: Int, id: String, body: String, verdict: String, invalidated: Bool? = nil) async throws -> Bool {
        let request = try journalRequest("beginApply", ["cursor": cursor, "packet": ["id": id, "body": body], "verdict": verdict])
        let reply = try applyEntries(request)
        struct Receipt: Decodable { let changed: [String]; let preparing: Bool?; let turnInvalidated: Bool? }
        let result = try JSONDecoder().decode(Receipt.self, from: Data(reply.utf8))
        try #require(result.preparing != true, "Use the Expo fixture for multi-slice replay.")
        if let invalidated { #expect(result.turnInvalidated == invalidated) }
        return !result.changed.isEmpty
    }


    func pendingOperations() throws -> Int {
        try call("OrbitSync", ["action": "status"]).read("pending")
    }

    func savedGrades() throws -> [Int] {
        try rows("SELECT ease FROM revlog ORDER BY id", []).map { try #require($0.first as? Int) }
    }

    func firstChange() throws -> Envelope {
        let page = try call("OrbitSync", ["action":"pending"])
        let entries: [Object] = try page.read("packets")
        return try JSONDecoder().decode(Envelope.self, from: JSONSerialization.data(withJSONObject: entries[0]))
    }

    // Take the next learning step on this exact card without waiting for
    // the scheduler's due timer or answering the rest of the sample deck.
    fileprivate func followUp(_ id: String) throws {
        let states = try call("GetSchedulingStates", ["cid": id])
        try call("AnswerCard", [
            "cardId": id, "currentState": try states.read("current") as Object,
            "newState": try states.read("good") as Object, "rating": "GOOD",
            "answeredAtMillis": String(Int(Date.now.timeIntervalSince1970 * 1000) + 1000),
            "millisecondsTaken": 1300
        ])
    }

    func closeShelfForRestart() throws {
        try call("CloseCollection")
    }

    fileprivate func seedReplica(key: String) throws {
        try seedTestCards()
        // Mirror Mac enrollment. Both copies must already have the same
        // stream identity before either phone tries to open its link.
        try call("OrbitSync", ["action": "enable", "key": key])
        try call("CloseCollection")
    }
}

struct OrbitSyncTests {
    func replicas(at root: URL) async throws -> (Collection, Collection) {
        let a = root.appending(path: "A"), b = root.appending(path: "B")
        let key = String(repeating: "a", count: 64)
        try await Collection(folder: a).seedReplica(key: key)
        try FileManager.default.copyItem(at: a, to: b)
        let config = ["key": key, "token": String(repeating: "b", count: 64),
                      "url": "http://127.0.0.1:4181/v1/changes"]
        for folder in [a,b] {
            try JSONEncoder().encode(config).write(to: folder.appending(path: "orbit-sync.json"))
        }
        return (Collection(folder: a), Collection(folder: b))
    }

    @Test func pairedStudySetUpgradeAndRecovery() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let folder = root.appending(path: "B")
        let old = StudySet(name: "Previous", refs: [StudyRef(note_guid: "missing", card_ord: 2)])
        try JSONEncoder().encode(StudyShelf(sets: [old])).write(to: folder.appending(path: "study-sets.json"))
        let migrated = try #require(try await phone.studySets().last)
        let id = try #require(migrated.id)
        #expect(migrated.refs == old.refs)
        let summary = try #require(try await phone.studySets(includeRefs: false).last)
        #expect(summary.count == 1 && summary.refs.isEmpty)
        #expect(try await phone.studySet(id).refs == old.refs)
        let packet = try await phone.firstChange()
        #expect(try await mac.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted"))
        #expect(try await mac.studySets().last?.id == id)
        try await phone.editMembership(.init(op: .delete, name: old.name, id: id))
        let deleted = try #require(try await phone.studySets().last?.deletedAt)
        await #expect(throws: OrbitError.self) { _ = try await phone.studySet(id) }
        try await phone.restoreSet(id, deletedAt: deleted)
        do {
            try await phone.editMembership(.init(op: .delete, name: old.name, id: "stale"))
            Issue.record("Accepted a stale study set ID.")
        } catch let error as OrbitError {
            #expect(error.errorDescription == "This study set is no longer available.")
        }
        try await phone.closeShelfForRestart()
        let reopened = Collection(folder: folder)
        let saved = try await reopened.studySets().dropFirst()
        #expect(saved.count == 1 && saved.first?.id == id && saved.first?.refs == old.refs)
    }

    @Test func editDuringReviewWaitsForExplicitReveal() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let open = try #require(try await phone.next(deck.deckId))
        #expect(open.watched)
        // Dependency matching is tested against the shared native API.
        // Here we exercise what the actor does with a real peer edit.
        let cards = try await mac.search("", scope: "", deckID: nil)
        let other = try #require(cards.first(where: { $0 != open.cardID }))
        var unrelated = try await mac.detail(other).draft
        unrelated.fields[1] = "An edit to a different answer"
        try await mac.save(unrelated)
        let separate = try await mac.firstChange()
        #expect(try await phone.applyOrbit(1, id: separate.id, body: separate.body, verdict: "accepted", invalidated: false))
        #expect(try await !mac.applyOrbit(1, id: separate.id, body: separate.body, verdict: "accepted"))
        #expect(try await phone.issuedID() == open.id)
        #expect(try await phone.detail(other).draft.fields[1] == unrelated.fields[1])

        var draft = try await mac.detail(open.cardID).draft
        draft.fields[1] = "A corrected answer"
        try await mac.save(draft)
        let packet = try await mac.firstChange()
        #expect(try await phone.applyOrbit(2, id: packet.id, body: packet.body, verdict: "accepted", invalidated: true))
        #expect(try await phone.issuedID() == nil)
        for _ in 0..<2 {
            let held = try await phone.refreshReview(deck.deckId, preserving: open.id)
            #expect(held.turn == nil && held.queuedCardID == open.cardID)
            #expect(try await phone.issuedID() == nil)
        }
        await #expect(throws: OrbitError.self) { try await phone.grade(open.id, .good) }
        let fresh = try #require(try await phone.next(deck.deckId))
        #expect(fresh.cardID == open.cardID && fresh.id != open.id)
        #expect(fresh.generation > open.generation)
        try await phone.grade(fresh.id, .good)
        #expect(try await phone.detail(open.cardID).reviews == 1)
    }

    @Test func noteDeletionDuringOfflineReviewRetiresOnlyTheProvisionalGrade() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let first = try #require(try await phone.next(deck.deckId))
        let note = try #require(try await mac.detail(first.cardID).draft.id)
        try await mac.deleteNote(note)
        try await phone.grade(first.id, .again, session: "offline")
        let offline = try await phone.firstChange()
        let deletion = try await mac.firstChange()
        _ = try await phone.applyOrbit(1, id: deletion.id, body: deletion.body, verdict: "accepted")
        #expect(try await phone.firstChange().id == offline.id)
        #expect(try await phone.reviewProgress("offline")?.answers == 0)
        #expect(try await phone.reviewSteps().isEmpty)
        #expect(try await phone.todayTotals()?.count == 0)
        let next = try #require(try await phone.next(deck.deckId))
        #expect(next.cardID != first.cardID)
        _ = try await phone.applyOrbit(2, id: offline.id, body: offline.body, verdict: "conflict")
        #expect(try await phone.reviewProgress("offline")?.retainedAnswers == 1)
        #expect(try await phone.refreshReview(deck.deckId, preserving: next.id).turn?.id == next.id)
    }

    @Test func removingOpenDeckFinishesReviewWithoutFallingBackToDefault() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let open = try #require(try await phone.next(deck.deckId))
        try await phone.save(NoteDraft(deckID: "1", fields: ["Another question", "Another answer"]))
        try await mac.deleteDeck(deck.deckId)
        let deletion = try await mac.firstChange()
        _ = try await phone.applyOrbit(1, id: deletion.id, body: deletion.body, verdict: "accepted")
        let held = try await phone.refreshReview(deck.deckId, preserving: open.id)
        #expect(held.turn == nil && held.queuedCardID == nil)
        #expect(try await phone.next(deck.deckId) == nil)
        await #expect(throws: OrbitError.self) { try await phone.grade(open.id, .easy) }
        #expect(try await phone.next("1") != nil)
    }

    @Test func lostGradeReplySurvivesEchoAndOwnerRestart() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let turn = try #require(try await phone.next(deck.deckId))
        let session = "lost-reply"
        #expect(try await phone.gradeResult(turn.id, .good, session: session) == nil)
        let steps = try await phone.grade(turn.id, .good, session: session)
        #expect(!steps.isEmpty)
        #expect(try await phone.gradeResult(turn.id, .good, session: session) == steps)
        #expect(try await phone.gradeResult(turn.id, .easy, session: session) == nil)
        let packet = try await phone.firstChange()
        _ = try await mac.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted")
        // The peer knows the grade, never the phone's command ticket.
        #expect(try await mac.gradeResult(turn.id, .good, session: session) == nil)
        _ = try await phone.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted")
        try await phone.closeShelfForRestart()
        let reopened = Collection(folder: root.appending(path: "B"))
        #expect(try await reopened.gradeResult(turn.id, .good, session: session) == [])
        #expect(try await reopened.detail(turn.cardID).history.count == 1)
        #expect(try await reopened.gradeResult(UUID(), .good, session: session) == nil)
    }

    @Test func gradeAndUndoAcrossReplicas() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let first = try #require(try await phone.next(deck.deckId))
        let stale = try #require(try await mac.next(deck.deckId))
        #expect(first.cardID == stale.cardID)
        let unchanged = try #require(try await mac.refreshReview(deck.deckId, preserving: stale.id).turn)
        #expect(unchanged.id == stale.id && unchanged.generation == stale.generation)
        try await phone.grade(first.id, .easy)
        let packet = try await phone.firstChange()
        #expect(try await mac.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted"))
        #expect(try await !phone.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted"))
        await #expect(throws: OrbitError.self) { try await mac.grade(stale.id, .again) }
        #expect(try await mac.detail(first.cardID).history.count == 1)
        let held = try await mac.refreshReview(deck.deckId, preserving: stale.id)
        #expect(held.turn == nil && held.queuedCardID != stale.cardID)
        #expect(try await mac.issuedID() == nil)
        let advanced = try #require(try await mac.next(deck.deckId))
        #expect(held.queuedCardID == advanced.cardID)
        _ = try await mac.refreshReview(deck.deckId, preserving: stale.id)
        #expect(try await mac.issuedID() == advanced.id)
        #expect(advanced.id != stale.id && advanced.cardID != first.cardID)
        #expect(advanced.remaining == first.remaining - 1)
        try await phone.undo()
        let undo = try await phone.firstChange()
        #expect(try await mac.applyOrbit(2, id: undo.id, body: undo.body, verdict: "accepted"))
        #expect(try await mac.detail(first.cardID).history.isEmpty)
        let refreshed = try await mac.refreshReview(deck.deckId, preserving: advanced.id)
        let restored: Turn
        if let kept = refreshed.turn { restored = kept }
        else { restored = try #require(try await mac.next(deck.deckId)) }
        #expect(restored.remaining == first.remaining)
        #expect(try await mac.todayTotals()?.count == 0)
    }

    @Test func undoSurvivesAnotherCardsReview() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let first = try #require(try await phone.next(deck.deckId))
        let steps = try await phone.grade(first.id, .easy, session: "local")
        let receipt = try #require(steps.first)
        let packet = try await phone.firstChange()
        for device in [mac, phone] {
            _ = try await device.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted")
        }
        let other = try #require(try await mac.next(deck.deckId))
        #expect(other.cardID != first.cardID)
        try await mac.grade(other.id, .easy)
        let remote = try await mac.firstChange()
        for device in [mac, phone] {
            _ = try await device.applyOrbit(2, id: remote.id, body: remote.body, verdict: "accepted")
        }
        let refreshed = try await phone.refreshReview(deck.deckId, preserving: nil, session: "local")
        #expect(refreshed.steps == steps)
        #expect(refreshed.progress?.answers == 1)
        #expect(try await phone.reviewProgress("unrelated") == nil)
        await #expect(throws: OrbitError.self) { try await phone.undoReview(receipt + 1) }
        try await phone.undoReview(receipt)
        #expect(try await phone.history().last?.source == "Undo")
        #expect(try await phone.reviewProgress("local")?.answers == 0)
        await #expect(throws: OrbitError.self) { try await phone.undoReview(receipt) }
        let undo = try await phone.firstChange()
        _ = try await mac.applyOrbit(3, id: undo.id, body: undo.body, verdict: "accepted")
        #expect(try await mac.detail(first.cardID).history.isEmpty)
        #expect(try await mac.detail(other.cardID).history.count == 1)
        #expect(try await mac.todayTotals()?.count == 1)
    }

    @Test(arguments: [false, true])
    func compareOfflineGradesAndRestoreOnPhone(linked: Bool) async throws {
        struct Inbox: Decodable {
            struct Row: Decodable {
                let kind, id, version: String
                let canRestore: Bool
                struct Rating: Decodable { let rating: Int }
                let retainedReviews: [Rating]?
            }
            let entries: [Row]
            let total: Int
        }
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await mac.decks().first(where: { $0.due > 0 }))
        let local = try #require(try await mac.next(deck.deckId))
        let remote = try #require(try await phone.next(deck.deckId))
        #expect(local.cardID == remote.cardID)
        try await mac.grade(local.id, .easy)
        let steps = try await phone.grade(remote.id, linked ? .again : .good, session: "offline")
        #expect(try await phone.reviewProgress("offline")?.answers == 1)
        if linked { try await phone.followUp(remote.cardID) }
        let first = try await mac.firstChange()
        let second = try await phone.firstChange()
        for device in [mac, phone] {
            _ = try await device.applyOrbit(1, id: first.id, body: first.body, verdict: "accepted")
            _ = try await device.applyOrbit(2, id: second.id, body: second.body, verdict: "conflict")
        }
        if linked {
            let third = try await phone.firstChange()
            for device in [mac, phone] {
                _ = try await device.applyOrbit(3, id: third.id, body: third.body, verdict: "conflict")
            }
        }
        let result = try await phone.refreshReview(deck.deckId, preserving: nil, session: "offline")
        #expect(result.progress?.answers == 0)
        #expect(result.progress?.retainedAnswers == 1)
        let stale = try #require(steps.first)
        #expect(try await phone.reviewSteps().isEmpty)
        await #expect(throws: OrbitError.self) { try await phone.undoReview(stale) }
        let unrelated = try await phone.orbitJournal(journalRequest("inspectConflicts", ["cardId": "1"]))
        #expect(try JSONDecoder().decode(Inbox.self, from: Data(unrelated.utf8)).total == 0)
        let raw = try await phone.orbitJournal(journalRequest("inspectConflicts", ["cardId": local.cardID]))
        let page = try JSONDecoder().decode(Inbox.self, from: Data(raw.utf8))
        #expect(page.total == 1 && page.entries.count == 1)
        let entry = try #require(page.entries.first)
        if linked { #expect(entry.retainedReviews?.map(\.rating) == [1, 3]) }
        #expect(entry.kind == "review" && entry.canRestore)
        _ = try await phone.orbitJournal(journalRequest("resolveConflict", ["id": entry.id, "version": entry.version, "choice": "restore"]))
        #expect(try await phone.reviewProgress("offline")?.retainedAnswers == 0)
        #expect(try await phone.reviewProgress("offline")?.answers == 1)
        let decision = try await phone.firstChange()
        for device in [mac, phone] {
            _ = try await device.applyOrbit(linked ? 4 : 3, id: decision.id, body: decision.body, verdict: "accepted")
            let resolved = try await device.orbitJournal(journalRequest("inspectConflicts"))
            #expect(try JSONDecoder().decode(Inbox.self, from: Data(resolved.utf8)).total == 0)
            let detail = try await device.detail(local.cardID)
            #expect(detail.reviews == (linked ? 2 : 1))
            #expect(detail.history.map(\.rating) == (linked ? [3, 1] : [3]))
            let ratings = try await device.todayTotals()?.ratings
            #expect(ratings == (linked ? [1, 0, 1, 0] : [0, 0, 1, 0]))
        }
        // The extra linked grade was recorded outside this session.
        #expect(try await phone.reviewProgress("offline")?.answers == 1)
        await #expect(throws: OrbitError.self) { try await phone.undoReview(stale) }
    }
}
