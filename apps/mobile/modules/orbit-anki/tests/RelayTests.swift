import Foundation
import Testing
@testable import OrbitAnki

struct RelayTests {
    private func checkBufferedReads(_ link: OrbitLink) throws {
        var ahead = RelayReadAhead()
        // A local database restore can leave the cursor unchanged while
        // replacing the very history the in-flight response depended on.
        ahead.start(link: link, after: 1, checkpoint: String(repeating: "a", count: 64))
        let changed = try ahead.take(for: ["cursor": 1, "packets": [Object](),
                                          "checkpoint": String(repeating: "b", count: 64)])
        #expect(changed == nil && ahead.cursor == nil)
        ahead.start(link: link, after: 1)
        let partial = try ahead.take(for: ["cursor": 0, "packets": [Object]()])
        #expect(partial == nil && ahead.cursor == nil)
        ahead.start(link: link, after: 1)
        let upload = try ahead.take(for: ["cursor": 1, "packets": [Object()]])
        #expect(upload == nil && ahead.cursor == nil)
        ahead.start(link: link, after: 1)
        let buffered = try ahead.take(for: ["cursor": 1, "packets": [Object]()])
        let next = try #require(buffered)
        #expect(next.cursor == 1 && !next.polling && ahead.cursor == nil)
        next.task.cancel()
    }

    @Test(.enabled(if: ProcessInfo.processInfo.environment["ORBIT_TEST_SEED"] != nil))
    func roundTripToMac() async throws {
        let endpoint = try #require(ProcessInfo.processInfo.environment["ORBIT_TEST_SEED"])
        let url = try #require(URL(string: endpoint))
        try #require(url.host == "127.0.0.1")
        let (bytes, _) = try await URLSession.shared.data(from: url)
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let target = root.appending(path: "Replica")
        let invite = try JSONDecoder().decode(OrbitInvite.self, from: bytes)
        // Lose the claim response. The installer has to reuse the pending key.
        let (claimed, pending) = try await invite.claim(at: target)
        #expect(claimed.token != invite.token)
        try await OrbitPairing.shared.install(bytes, at: target)
        let pendingID = try #require(pending)
        #expect(try LinkKeychain.lookup(pendingID) == nil)
        #expect(try OrbitLink.read(target)?.token == claimed.token)
        let id = try String(contentsOf: target.appending(path: "orbit-account"), encoding: .utf8)
        defer { LinkKeychain.remove(id) }
        #expect(!FileManager.default.fileExists(atPath: target.appending(path: "orbit-sync.json").path))
        let moon = target.appending(path: "collection.media/moon.png")
        #expect(!FileManager.default.fileExists(atPath: moon.path))
        await #expect(throws: OrbitError.self) { try await OrbitPairing.shared.install(bytes, at: target) }
        // A partial commit or a newly saved grade invalidates a read-only
        // request. Use the real disposable relay, without applying its data.
        let installed = try OrbitLink.read(target)
        try checkBufferedReads(try #require(installed))
        let phone = Collection(folder: target)
        let arrival = target.appending(path: "collection.media/arrival.png")
        let partial = try #require(try await phone.transfers.step(wait: false, owner: phone))
        #expect(partial.seedRemaining == 2)
        #expect(partial.cursor == 1 && partial.receiving == 1 && !partial.changed)
        #expect(!FileManager.default.fileExists(atPath: arrival.path))
        let open = try #require(try await phone.next("1"))
        // The first packet is only a fragment of the edited note. It must
        // neither publish partial content nor invalidate a visible turn.
        var page = try #require(try await phone.syncOrbit(wait: false))
        #expect(!page.changed && page.more && page.conflicts == 0)
        #expect(await phone.orbitReadAhead.cursor == page.cursor)
        #expect(try await phone.firstField()?.hasPrefix("Closest star") == true)
        // While the import is still streaming, send two dependent writes.
        // The second reaches the relay before either echo can retire locally.
        let inbox = try await phone.saveDeck("Receiving")
        page = try #require(try await phone.syncOrbit(wait: false))
        let stored = await phone.orbitUploads.head
        #expect(page.pending == 1 && stored > page.cursor)
        _ = try await phone.saveDeck("During catch-up", id: inbox)
        page = try #require(try await phone.syncOrbit(wait: false))
        #expect(page.pending == 2)
        #expect(await phone.orbitUploads.head == stored + 1)
        for _ in 0..<20 where page.more {
            page = try #require(try await phone.syncOrbit(wait: false))
        }
        #expect(!page.more && page.changed && page.conflicts == 0)
        #expect(await phone.orbitReadAhead.cursor == nil)
        #expect(await phone.orbitUploads.head == 0)
        // The next batch starts while decisions replay. A rename appended
        // after dispatch must not be acknowledged by that buffered batch.
        for index in 0..<265 {
            _ = try await phone.saveDeck("Offline \(index)", id: inbox)
        }
        page = try #require(try await phone.syncOrbit(wait: false))
        #expect(page.pending > 1 && page.conflicts == 0)
        #expect(await phone.orbitReadAhead.cursor == page.cursor)
        #expect(await phone.orbitReadAhead.batchCount == page.pending)
        _ = try await phone.saveDeck("During catch-up", id: inbox)
        page = try #require(try await phone.syncOrbit(wait: false))
        #expect(page.pending == 1 && page.more)
        page = try #require(try await phone.syncOrbit(wait: false))
        #expect(!page.more && page.pending == 0 && page.conflicts == 0)
        #expect(try await phone.learnAheadSeconds() == 570)
        #expect(try await phone.importedPlanets() == 1024)
        let front = try await phone.firstField()
        #expect(front == "From the Mac\u{1f}" + String(repeating: "Answer.", count: 40000))
        let held = try await phone.refreshReview("1", preserving: open.id)
        #expect(held.turn == nil && held.queuedCardID != nil)
        #expect(await phone.issued == nil)
        let next = try #require(try await phone.next("1"))
        #expect(held.queuedCardID == next.cardID)
        #expect(next.cardID != open.cardID && next.remaining == 2)
        await #expect(throws: OrbitError.self) { try await phone.grade(open.id, .again) }
        let previous = try await phone.detail(open.cardID)
        #expect(previous.draft.tags == "astronomy")
        #expect(previous.reviews == 1 && previous.interval > 0)
        #expect(previous.history.first?.rating == 4 && previous.history.first?.milliseconds == 1200)
        let items = try await phone.libraryItems()
        let tree = try await phone.decks()
        #expect(try await phone.todayTotals()?.ratings == [0, 0, 0, 1])
        let optics = try #require(tree.flatMap(\.branch).first { $0.name == "Optics" })
        #expect(optics.newCount == 1)
        #expect(items.orbitDeckCovers[optics.deckId]?.tone == "midnight" && items.orbitDeckCovers[optics.deckId]?.symbol == "physics")
        #expect(items.orbitDeckCovers[optics.deckId]?.scene == "waves" && items.orbitDeckCovers[optics.deckId]?.lettering == "serif")
        let savedQuery = try #require(items.savedFilters["Experiments"])
        let matches = try await phone.browse(savedQuery, scope: "", deckID: nil)
        #expect(matches.total == 1)
        let turn = try #require(try await phone.next(optics.deckId))
        #expect(try await phone.flagValue(turn.cardID) == 2)
        let practice = try #require(try await phone.studySets().first { $0.name == "Practice" })
        #expect(try await phone.studyCards(refs: practice.refs).map(\.id) == [turn.cardID])
        let newMember = try await phone.studyCards(ids: [next.cardID]).map(\.ref)
        try await phone.updateSet(practice.name, refs: newMember, remove: false, expectedID: practice.id)
        try await phone.updateSet("Phone selections", refs: newMember, remove: false)
        #expect(await phone.issued?.id == turn.id)
        var draft = try await phone.detail(turn.cardID).draft
        #expect(draft.fields == ["<b>Prism</b>[sound:prism.mp3]", "Dispersion"] && draft.tags == "physics")
        // The active review gets both audio chunks before the earlier image
        // finishes. The resumable stream still commits only its next chunk.
        let early = try #require(try await phone.transfers.step(wait: false, owner: phone))
        #expect(early.cursor == 2 && early.receiving == 1 && early.keys == ["media", "media:prism.mp3"])
        let audio = target.appending(path: "collection.media/prism.mp3")
        #expect(try Data(contentsOf: audio) == Data(repeating: 37, count: 140000))
        #expect(!FileManager.default.fileExists(atPath: arrival.path))
        try await phone.grade(turn.id, .easy)
        draft.fields[1] = "Refraction"
        draft.tags = "physics rainbow"
        try await phone.save(draft)
        _ = try await phone.saveDeck("Science::Light", id: optics.deckId)
        try await phone.save(NoteDraft(deckID: optics.deckId, fields: [
            "Mirror", String(repeating: "Reflection", count: 25000)
        ]))
        var receipt = try #require(try await phone.syncOrbit(wait: false))
        #expect(receipt.pending > 0)
        for _ in 0..<8 where receipt.more {
            receipt = try #require(try await phone.syncOrbit(wait: false))
        }
        #expect(receipt.cursor > page.cursor && receipt.pending == 0 && receipt.conflicts == 0)
        #expect(try await phone.todayTotals()?.count == 2)
        #expect(try await phone.detail(turn.cardID).draft.tags == "physics rainbow")
        // Recreate the transfer actor during an image download. Grading and
        // syncing the answer already finished while the file was incomplete.
        // Lose the two private chunks, leaving SQLite and the verified
        // audio preview intact. After the first repair page the network
        // reader is at row one while the public cursor must stay at two.
        let staging = target.appending(path: "orbit-media")
        let parts = try FileManager.default.contentsOfDirectory(at: staging, includingPropertiesForKeys: nil)
        let imagePart = try #require(parts.first { $0.pathExtension == "part" && !$0.lastPathComponent.hasPrefix("seed-") })
        try FileManager.default.removeItem(at: imagePart)
        let resumed = OrbitMedia(folder: target)
        for _ in 0..<2 {
            let repair = try #require(try await resumed.step(wait: false, owner: phone))
            #expect(repair.cursor == 2 && repair.more && !repair.changed && repair.receiving == 1)
            #expect(!FileManager.default.fileExists(atPath: arrival.path))
        }
        #expect(try Data(contentsOf: audio) == Data(repeating: 37, count: 140000))
        _ = try await resumed.step(wait: false, owner: phone)
        #expect(try await phone.attachmentCount() == 0)
        let complete = try #require(try await resumed.step(wait: false, owner: phone))
        #expect(complete.cursor == 4 && complete.receiving == 0 && complete.changed)
        #expect(try Data(contentsOf: arrival) == Data(repeating: 19, count: 480000))
        _ = try await resumed.step(wait: false, owner: phone)
        let replay = try #require(try await resumed.step(wait: false, owner: phone))
        #expect(replay.cursor == 6 && !replay.changed && replay.pending == 0)
        try Data("From iOS".utf8).write(to: target.appending(path: "collection.media/phone.txt"))
        let sent = try #require(try await resumed.step(wait: false, owner: phone))
        #expect(sent.cursor == 7 && sent.pending == 0)

        // Restore the requested seed image before an unrelated file, even
        // after recreating the actor with one chunk already on disk.
        resumed.prioritize(["<img src='moon.png'>"])
        let prefix = try #require(try await resumed.step(wait: true, owner: phone))
        #expect(prefix.cursor == 7 && !prefix.changed && prefix.seedRemaining == 2)
        #expect(!FileManager.default.fileExists(atPath: moon.path))
        let restarted = OrbitMedia(folder: target)
        restarted.prioritize(["<img src='moon.png'>"])
        let picture = try #require(try await restarted.step(wait: false, owner: phone))
        #expect(picture.cursor == 7 && picture.keys == ["media", "media:moon.png"])
        #expect(picture.seedRemaining == 1 && picture.more)
        #expect(try Data(contentsOf: moon) == Data(repeating: 7, count: 1024 * 1024 + 42))
        let last = try #require(try await restarted.step(wait: false, owner: phone))
        #expect(last.cursor == 7 && last.seedRemaining == nil && !last.more)
        #expect(last.pending == 0 && last.conflicts == 0)

        // Change the source before the media actor gets any time. Both the
        // saved note version and the replacement must reach the Mac.
        let sound = target.appending(path: "collection.media/message.m4a")
        try Data("at save".utf8).write(to: sound)
        // A new editing session must start with the revision that now owns
        // the earlier save. Reusing its old draft would be a stale edit.
        draft = try await phone.detail(turn.cardID).draft
        draft.fields[1] = "Refraction[sound:message.m4a]"
        try await phone.save(draft)
        #expect(try await phone.attachmentCount() == 1)
        try Data("replacement".utf8).write(to: sound)
        receipt = try #require(try await phone.syncOrbit(wait: false))
        #expect(receipt.pending == 0)
        let saved = try #require(try await restarted.step(wait: false, owner: phone))
        #expect(saved.cursor == 8 && saved.pending == 1)
        #expect(try await phone.attachmentCount() == 0)
        let replacement = try #require(try await restarted.step(wait: false, owner: phone))
        #expect(replacement.cursor == 9 && replacement.pending == 0)
        #expect(try Data(contentsOf: sound) == Data("replacement".utf8))

        var revoke = URLRequest(url: url.appending(path: "revoke"))
        revoke.httpMethod = "POST"
        let (_, response) = try await URLSession.shared.data(for: revoke)
        #expect((response as? HTTPURLResponse)?.statusCode == 204)
        _ = try await phone.saveDeck("Science::Local", id: optics.deckId)
        let paused = try #require(try await phone.syncOrbit(wait: false))
        #expect(paused.accessDenied == true && paused.pending == 1 && paused.cursor == receipt.cursor)
        let pausedMedia = try #require(try await resumed.step(wait: false, owner: phone))
        #expect(pausedMedia.accessDenied == true && pausedMedia.cursor == 9)

        let queued = try await phone.firstChange()
        try await phone.closeShelfForRestart()
        let (fresh, _) = try await URLSession.shared.data(from: url.appending(path: "recover"))
        // A usable Keychain item must never be overwritten, even when the
        // relay revoked that device. Only simulate loss in this test host.
        await #expect(throws: OrbitError.self) { try await OrbitPairing.shared.recover(fresh, at: target) }
        LinkKeychain.remove(id)
        #expect(try LinkRecovery.missingAccount(in: target) == id)
        let replacementInvite = try JSONDecoder().decode(OrbitInvite.self, from: fresh)
        // A partial backup can still contain the seed inventory after
        // losing the journal. It must not consume the fresh invitation.
        let incomplete = root.appending(path: "Incomplete")
        let journal = incomplete.appending(path: "orbit-media")
        try FileManager.default.createDirectory(at: journal, withIntermediateDirectories: true)
        try Data(id.utf8).write(to: incomplete.appending(path: "orbit-account"))
        try Data().write(to: journal.appending(path: "journal.initialized"))
        try Data("[]".utf8).write(to: journal.appending(path: "seed.json"))
        await #expect(throws: OrbitError.self) {
            try await OrbitPairing.shared.recover(fresh, at: incomplete)
        }
        #expect(try LinkKeychain.lookup(id) == nil)
        let (_, savedClaim) = try await replacementInvite.claim(at: target)
        try await OrbitPairing.shared.recover(fresh, at: target)
        #expect(try LinkKeychain.lookup(try #require(savedClaim)) == nil)
        #expect(try LinkRecovery.missingAccount(in: target) == nil)
        #expect(try OrbitLink.read(target)?.token != claimed.token)
        let recovered = Collection(folder: target, requiresPairing: true)
        let original = try await recovered.firstChange()
        #expect(original.id == queued.id && original.body == queued.body)
        let synced = try #require(try await recovered.syncOrbit(wait: false))
        #expect(synced.pending == 0 && synced.cursor == paused.cursor + 1 && synced.conflicts == 0)
        let media = try #require(try await recovered.transfers.step(wait: false, owner: recovered))
        #expect(media.cursor == 9 && media.accessDenied != true)
    }
}

extension Collection {
    fileprivate func learnAheadSeconds() throws -> Int {
        let settings: Object = try call("GetPreferences").read("scheduling")
        return try settings.read("learnAheadSecs")
    }

    fileprivate func flagValue(_ cid: String) throws -> Int? {
        try rows("SELECT flags FROM cards WHERE id=?", [cid]).first?.first as? Int
    }

    fileprivate func importedPlanets() throws -> Int? {
        try rows("SELECT count(*) FROM cards c JOIN notes n ON n.id=c.nid WHERE n.flds LIKE 'Planet %'", []).first?.first as? Int
    }

    fileprivate func firstField() throws -> String? {
        try rows("SELECT flds FROM notes ORDER BY id LIMIT 1", []).first?.first as? String
    }
}
