import CryptoKit
import Foundation
import Testing
@testable import OrbitAnki

struct MediaRecoveryTests {
    // Ask the same Rust journal used by the app to seal the real bytes.
    // Keep dictionaries containing Any inside this synchronous helper.
    private func packets(in folder: URL, link: OrbitLink, offset: Int = 0) throws -> [Envelope] {
        struct Page: Decodable { let packets: [Envelope] }
        let journal = try Backend()
        return try ["moon.png", "voice.mp3", "sun.png"].enumerated().map { index, name in
            try Data([UInt8(index + 1 + offset)]).write(to: folder.appending(path: name))
            let data = try journal.data("OrbitMedia", [
                "directory": folder.path, "key": link.key, "action": "pending"
            ])
            let page = try JSONDecoder().decode(Page.self, from: data)
            return try #require(page.packets.last)
        }
    }

    private func page(_ packets: [Envelope], after cursor: Int, damaged: Bool) throws -> RelayPage {
        let rows: [Object] = packets.enumerated().dropFirst(cursor).map { index, packet in
            var body = packet.body
            if damaged && index == 1 {
                body = (body.first == "0" ? "1" : "0") + body.dropFirst()
            }
            return ["cursor": index + 1, "id": packet.id, "body": body]
        }
        let data = try JSONSerialization.data(withJSONObject: ["head": packets.count, "changes": rows])
        return try RelayPage(data, cursor: cursor, media: true, submitted: [:])
    }

    @Test func orderedDeletionCanBeRecoveredFromAFieldWhilePaused() async throws {
        struct History: Decodable {
            struct Entry: Decodable {
                let cursor: Int
                let previous: String
                let incoming: String?
            }
            let entries: [Entry]
        }
        let files = FileManager.default
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? files.removeItem(at: root) }
        let (_, phone) = try await OrbitSyncTests().replicas(at: root)
        let folder = root.appending(path: "B")
        let link = try #require(try OrbitLink.read(folder))
        let source = root.appending(path: "A/collection.media")
        let media = folder.appending(path: "collection.media")
        let name = "missing.mp3"
        let bytes = Data([1, 2, 3])
        let sender = try Backend()
        func pending() throws -> [Envelope] {
            struct Batch: Decodable { let packets: [Envelope] }
            let data = try sender.data("OrbitMedia", [
                "directory": source.path, "key": link.key, "action": "pending"
            ])
            return try JSONDecoder().decode(Batch.self, from: data).packets
        }
        try bytes.write(to: source.appending(path: name))
        try #require(try pending().count == 1)
        try files.removeItem(at: source.appending(path: name))
        // One replay page can contain the complete lifetime of the file.
        // The phone might never have shown it in the working directory.
        let batch = try pending()
        try #require(batch.count == 2)
        let journal = await phone.transfers
        let events = try page(batch, after: 0, damaged: false)
        _ = try await journal.replay(events, after: 0, link: link, owner: phone, scanning: true, seed: nil)
        _ = try await phone.orbitPause(true)
        let global = try await journal.conflictPage(before: nil, owner: phone)
        #expect(try JSONDecoder().decode(History.self, from: Data(global.utf8)).entries.isEmpty)
        let local = try await journal.conflictPage(before: nil, name: name, owner: phone)
        let history = try JSONDecoder().decode(History.self, from: Data(local.utf8))
        let entry = try #require(history.entries.first)
        #expect(entry.cursor == 2 && entry.incoming == nil)
        let copy = try await journal.recoverConflict(cursor: 2, name: name, digest: entry.previous, owner: phone)
        #expect(try Data(contentsOf: media.appending(path: copy)) == bytes)
        #expect(!files.fileExists(atPath: media.appending(path: name).path))
    }

    @Test func competingAttachmentsExportIndependentVerifiedCopiesOffline() async throws {
        struct History: Decodable {
            struct Entry: Decodable {
                let cursor: Int
                let name, previous, incoming: String
            }
            let entries: [Entry]
        }
        let files = FileManager.default
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? files.removeItem(at: root) }
        let (mac, phone) = try await OrbitSyncTests().replicas(at: root)
        let folder = root.appending(path: "B")
        let link = try #require(try OrbitLink.read(folder))
        let media = folder.appending(path: "collection.media")
        let first = try packets(in: root.appending(path: "A/collection.media"), link: link)[0]
        let second = try packets(in: media, link: link, offset: 10)[0]
        let events = try page([first, second], after: 0, damaged: false)
        let journal = await phone.transfers
        _ = try await journal.replay(events, after: 0, link: link, owner: phone, scanning: true, seed: nil)
        _ = try await phone.orbitPause(true)
        let json = try await journal.conflictPage(before: nil, owner: phone)
        let history = try JSONDecoder().decode(History.self, from: Data(json.utf8))
        let row = try #require(history.entries.first)
        #expect(row.name == "moon.png" && row.cursor == 2)
        let live = media.appending(path: row.name)
        for (digest, byte) in [(row.previous, UInt8(1)), (row.incoming, UInt8(11))] {
            let copy = try await journal.exportConflict(cursor: 2, digest: digest, owner: phone)
            #expect(copy.pathExtension == "png")
            #expect(try Data(contentsOf: copy) == Data([byte]))
            try files.removeItem(at: copy)
            #expect(try Data(contentsOf: live) == Data([11]))
        }
        await #expect(throws: OrbitError.self) {
            _ = try await journal.exportConflict(cursor: 1, digest: row.previous, owner: phone)
        }
        let unrelated = try await journal.conflictPage(before: nil, name: "voice.mp3", owner: phone)
        #expect(try JSONDecoder().decode(History.self, from: Data(unrelated.utf8)).entries.isEmpty)
        await #expect(throws: OrbitError.self) {
            _ = try await journal.recoverConflict(cursor: 2, name: "voice.mp3", digest: row.previous, owner: phone)
        }
        let name = try await journal.recoverConflict(cursor: 2, name: row.name, digest: row.previous, owner: phone)
        #expect(name == "recovered-2-\(row.previous.prefix(32)).png")
        let copy = media.appending(path: name)
        #expect(try Data(contentsOf: copy) == Data([1]))
        #expect(try Data(contentsOf: live) == Data([11]))
        let retry = try await journal.recoverConflict(cursor: 2, name: row.name, digest: row.previous, owner: phone)
        #expect(retry == name)

        // Saving still takes the normal note path while paused. The peer
        // can receive that edit before its matching image is available.
        let id = try #require(try await phone.search("", scope: "", deckID: nil).first)
        var draft = try await phone.detail(id).draft
        draft.fields[1] = "<img src=\"\(name)\">"
        try await phone.save(draft)
        let edit = try await phone.firstChange()
        _ = try await mac.applyOrbit(1, id: edit.id, body: edit.body, verdict: "accepted")
        #expect(try await mac.detail(id).draft.fields == draft.fields)

        // In-place writes to a recovered file must never mutate the archive.
        try Data([88]).write(to: copy)
        await #expect(throws: OrbitError.self) {
            _ = try await journal.recoverConflict(cursor: 2, name: row.name, digest: row.previous, owner: phone)
        }
        #expect(try Data(contentsOf: copy) == Data([88]))
        #expect(try Data(contentsOf: folder.appending(path: "orbit-media/" + row.previous)) == Data([1]))
        try files.removeItem(at: copy)
        try Data([99]).write(to: folder.appending(path: "orbit-media/" + row.previous))
        await #expect(throws: OrbitError.self) {
            _ = try await journal.recoverConflict(cursor: 2, name: row.name, digest: row.previous, owner: phone)
        }
        #expect(!files.fileExists(atPath: copy.path))
        await #expect(throws: OrbitError.self) {
            _ = try await journal.exportConflict(cursor: 2, digest: row.previous, owner: phone)
        }
    }

    @Test func missingMediaJournalPreservesPendingFilesAndAllowsOfflineGrades() async throws {
        let files = FileManager.default
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? files.removeItem(at: root) }
        let (_, phone) = try await OrbitSyncTests().replicas(at: root)
        let folder = root.appending(path: "B")
        let link = try #require(try OrbitLink.read(folder))
        let queued = try packets(in: folder.appending(path: "collection.media"), link: link)
        let journal = folder.appending(path: "orbit-media/state.sqlite")
        let saved = root.appending(path: "saved.sqlite")
        try files.moveItem(at: journal, to: saved)

        await #expect(throws: OrbitError.self) {
            _ = try await phone.transfers.localStatus(owner: phone)
        }
        #expect(!files.fileExists(atPath: journal.path))
        // A missing attachment queue cannot block a text-only review.
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let turn = try #require(try await phone.next(deck.deckId))
        try await phone.grade(turn.id, .easy)
        #expect(try await phone.detail(turn.cardID).history.count == 1)

        try files.moveItem(at: saved, to: journal)
        let data = try Backend().data("OrbitMedia", [
            "directory": folder.appending(path: "collection.media").path,
            "key": link.key, "action": "pending"
        ])
        struct Page: Decodable { let packets: [Envelope] }
        let resumed = try JSONDecoder().decode(Page.self, from: data).packets
        #expect(resumed.map(\.id) == queued.map(\.id))
        #expect(resumed.map(\.body) == queued.map(\.body))
    }

    @Test func interruptedInstallRefreshesTheCardWithoutContactingTheRelay() async throws {
        let files = FileManager.default
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? files.removeItem(at: root) }
        let (_, phone) = try await OrbitSyncTests().replicas(at: root)
        let folder = root.appending(path: "B")
        let link = try #require(try OrbitLink.read(folder))
        let changes = try packets(in: root.appending(path: "A/collection.media"), link: link)
        let incoming = try page([changes[0]], after: 0, damaged: false)
        // Block the final rename, after the journal has saved the bytes.
        // The next request would start at 1 and never receive this file again.
        let path = folder.appending(path: "collection.media/moon.png")
        try files.createDirectory(at: path, withIntermediateDirectories: false)
        await #expect(throws: OrbitError.self) {
            try await phone.transfers.replay(incoming, after: 0, link: link, owner: phone,
                                             scanning: false, seed: nil)
        }
        try files.removeItem(at: path)
        // This fixture has no running relay. Even an idle poll must first
        // tell subscribers that the saved file became available locally.
        let progress = try #require(try await phone.transfers.step(wait: true, owner: phone))
        #expect(progress.cursor == 1 && progress.changed && progress.more)
        #expect(progress.interrupted == true && progress.keys == ["media", "media:moon.png"])
        #expect(try Data(contentsOf: path) == Data([1]))
    }

    @Test func localWriteFailurePublishesEarlierPicturesAndRetriesTheRecording() async throws {
        let files = FileManager.default
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? files.removeItem(at: root) }
        let (_, phone) = try await OrbitSyncTests().replicas(at: root)
        let folder = root.appending(path: "B")
        let link = try #require(try OrbitLink.read(folder))
        let changes = try packets(in: root.appending(path: "A/collection.media"), link: link)
        // The second packet contains byte 2. Block only its private object
        // path so the first install succeeds and all three packets are valid.
        let blocked = folder.appending(path: "orbit-media/" + SHA256.hash(data: Data([2])).hex)
        try files.createDirectory(at: blocked, withIntermediateDirectories: true)
        let initial = try page(changes, after: 0, damaged: false)
        let progress = try await phone.transfers.replay(initial, after: 0, link: link, owner: phone,
                                                       scanning: false, seed: nil)
        #expect(progress.cursor == 1 && progress.more && progress.invalidPacket == nil)
        #expect(progress.changed && progress.keys == ["media", "media:moon.png"])
        #expect(phone.reviewMediaReady(["moon.png"]))
        #expect(!phone.reviewMediaReady(["sun.png"]))

        // If the retry cannot save even its first row, the scheduler needs
        // the error for backoff. Otherwise it would request this page forever.
        let retry = try page(changes, after: 1, damaged: false)
        await #expect(throws: OrbitError.self) {
            try await phone.transfers.replay(retry, after: 1, link: link, owner: phone,
                                             scanning: false, seed: nil)
        }
        try files.removeItem(at: blocked)
        let finished = try await phone.transfers.replay(retry, after: 1, link: link, owner: phone,
                                                       scanning: false, seed: nil)
        #expect(finished.cursor == 3 && !finished.more && finished.invalidPacket == nil)
        #expect(finished.keys == ["media", "media:sun.png", "media:voice.mp3"])
        #expect(phone.reviewMediaReady(["moon.png", "voice.mp3", "sun.png"]))
    }

    @Test func anUnreadableAttachmentPausesAfterTheLastInstalledPicture() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (_, phone) = try await OrbitSyncTests().replicas(at: root)
        let folder = root.appending(path: "B")
        let link = try #require(try OrbitLink.read(folder))
        let changes = try packets(in: root.appending(path: "A/collection.media"), link: link)
        let damaged = try page(changes, after: 0, damaged: true)
        let paused = try await phone.transfers.replay(damaged, after: 0, link: link, owner: phone,
                                                      scanning: true, seed: nil)
        #expect(paused.cursor == 1 && paused.invalidPacket == 2)
        #expect(paused.changed && !paused.more)
        #expect(paused.keys == ["media", "media:moon.png"])
        #expect(phone.reviewMediaReady(["moon.png"]))
        #expect(!phone.reviewMediaReady(["voice.mp3"]))
        #expect(!phone.reviewMediaReady(["sun.png"]))

        // A fresh actor should be able to apply the exact same second ID
        // with its original bytes. No partial write can block this retry.
        let restarted = OrbitMedia(folder: folder)
        let fixed = try page(changes, after: 1, damaged: false)
        let resumed = try await restarted.replay(fixed, after: 1, link: link, owner: phone,
                                                 scanning: false, seed: nil)
        #expect(resumed.cursor == 3 && resumed.invalidPacket == nil && !resumed.more)
        #expect(phone.reviewMediaReady(["moon.png", "voice.mp3", "sun.png"]))
    }
}
