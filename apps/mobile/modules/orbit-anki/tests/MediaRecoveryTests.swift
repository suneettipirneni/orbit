import Foundation
import Testing
@testable import OrbitAnki

struct MediaRecoveryTests {
    // Ask the same Rust journal used by the app to seal the real bytes.
    // Keep dictionaries containing Any inside this synchronous helper.
    private func packets(in folder: URL, link: OrbitLink) throws -> [Envelope] {
        struct Page: Decodable { let packets: [Envelope] }
        let journal = try Backend()
        return try ["moon.png", "voice.mp3", "sun.png"].enumerated().map { index, name in
            try Data([UInt8(index + 1)]).write(to: folder.appending(path: name))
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
