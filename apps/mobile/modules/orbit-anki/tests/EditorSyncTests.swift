import Foundation
import Testing
@testable import OrbitAnki

extension OrbitSyncTests {
    @Test func incomingEditWhileTypingPreservesOtherFieldsAndRechecksEveryChoice() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let id = try #require(try await phone.search("", scope: "", deckID: nil).first)
        var front = try await mac.detail(id).draft
        var back = try await phone.detail(id).draft
        front.fields[0] = "Question from the Mac"
        front.tags = "updated"
        back.fields[1] = "Answer typed offline"
        try await mac.save(front)
        let first = try await mac.firstChange()
        _ = try await mac.applyOrbit(1, id: first.id, body: first.body, verdict: "accepted")
        _ = try await phone.applyOrbit(1, id: first.id, body: first.body, verdict: "accepted")

        // The host must reject a stale draft before changing the queue.
        // TypeScript rebases the untouched fields and retries at this revision.
        do {
            try await phone.save(back)
            Issue.record("A stale revision was accepted.")
            return
        } catch let stale as StaleNote {
            #expect(stale.current.fields[0] == front.fields[0])
            #expect(stale.current.tags == front.tags)
            #expect(try await phone.pendingOperations() == 0)
            var retry = stale.current
            retry.fields[1] = back.fields[1]
            try await phone.save(retry)
        }
        let second = try await phone.firstChange()
        _ = try await mac.applyOrbit(2, id: second.id, body: second.body, verdict: "accepted")
        _ = try await phone.applyOrbit(2, id: second.id, body: second.body, verdict: "accepted")
        let shared = try await mac.detail(id).draft
        #expect(shared.fields == [front.fields[0], back.fields[1]])
        #expect(shared.tags == front.tags)

        var mine = try await phone.detail(id).draft
        mine.fields[0] = "Unsaved question"
        mine.tags = "local"
        for cursor in 3...4 {
            var theirs = try await mac.detail(id).draft
            theirs.fields[0] = "Updated \(cursor)"
            theirs.fields[1] = "Peer answer \(cursor)"
            theirs.tags = "peer\(cursor)"
            try await mac.save(theirs)
            let change = try await mac.firstChange()
            _ = try await mac.applyOrbit(cursor, id: change.id, body: change.body, verdict: "accepted")
            _ = try await phone.applyOrbit(cursor, id: change.id, body: change.body, verdict: "accepted")
            do {
                try await phone.save(mine)
                Issue.record("An overlapping field must be reviewed before writing.")
                return
            } catch let stale as StaleNote {
                #expect(stale.current.fields == theirs.fields && stale.current.tags == theirs.tags)
                #expect(try await phone.pendingOperations() == 0)
                mine = stale.current
                mine.fields[0] = "Unsaved question"
                mine.tags = "local"
            }
        }
        mine.tags = "peer4"
        try await phone.save(mine)
        #expect(try await phone.pendingOperations() == 1)
        let final = try await phone.firstChange()
        _ = try await mac.applyOrbit(5, id: final.id, body: final.body, verdict: "accepted")
        let saved = try await mac.detail(id).draft
        #expect(saved.fields == ["Unsaved question", "Peer answer 4"] && saved.tags == "peer4")
    }

    @Test func deckRenameChecksPathAtCommit() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        try await mac.saveDeck("Science", id: deck.deckId)
        let packet = try await mac.firstChange()
        _ = try await phone.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted")
        await #expect(throws: DeckNameChanged.self) {
            try await phone.saveDeck("Physics", id: deck.deckId, expectedPath: deck.name)
        }
        try await phone.saveDeck("Science", id: deck.deckId, expectedPath: deck.name)
        #expect(try await phone.pendingOperations() == 0)
        try await phone.saveDeck("Physics", id: deck.deckId, expectedPath: "Science")
        #expect(try await phone.pendingOperations() == 1)
    }
    @Test func missingRevisionOrChangedLayoutCannotWriteTheOriginalNote() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (_, phone) = try await replicas(at: root)
        let id = try #require(try await phone.search("", scope: "", deckID: nil).first)
        let original = try await phone.detail(id).draft
        var stale = original
        stale.revision = nil
        stale.fields[0] = "Change without an original"
        let unversioned = stale
        await #expect(throws: OrbitError.self) { try await phone.save(unversioned) }
        var reordered = original
        reordered.labels.reverse()
        reordered.fields.reverse()
        let mismatched = reordered
        await #expect(throws: OrbitError.self) { try await phone.save(mismatched) }
        try await phone.save(original)
        #expect(try await phone.detail(id).draft.fields == original.fields)
        #expect(try await phone.pendingOperations() == 0)
    }

    @Test func draftCannotCreateACardInADeckRemovedWhileTyping() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let draft = NoteDraft(deckID: deck.deckId, fields: ["New question", "New answer"])
        try await mac.deleteDeck(deck.deckId)
        let removal = try await mac.firstChange()
        _ = try await phone.applyOrbit(1, id: removal.id, body: removal.body, verdict: "accepted")
        await #expect(throws: OrbitError.self) { try await phone.save(draft) }
        #expect(try await phone.pendingOperations() == 0)
        #expect(try await phone.search("New question", scope: "", deckID: nil).isEmpty)
    }
}
