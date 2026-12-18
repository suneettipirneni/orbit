import Foundation
import Testing
@testable import OrbitAnki

extension OrbitSyncTests {
    @Test func reviewAttachmentAvailabilityAndBurial() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let (mac, phone) = try await replicas(at: root)
        let deck = try #require(try await phone.decks().first(where: { $0.due > 0 }))
        let turn = try #require(try await phone.next(deck.deckId))
        let media = root.appending(path: "B/collection.media")
        let file = media.appending(path: "moon photo.png")
        #expect(!phone.reviewMediaReady(["moon photo.png"]))
        try Data().write(to: file)
        #expect(!phone.reviewMediaReady(["moon photo.png"]))
        try Data([1, 2, 3]).write(to: file)
        #expect(phone.reviewMediaReady(["moon photo.png"]))
        #expect(!phone.reviewMediaReady(["../orbit-sync.json"]))
        try FileManager.default.createSymbolicLink(at: media.appending(path: "link.png"),
                                                   withDestinationURL: file)
        #expect(!phone.reviewMediaReady(["link.png"]))
        #expect(!phone.reviewMediaReady(["moon photo.png", "voice.mp3"]))

        // A delayed tap cannot bury a different presentation. Once the
        // correct tap wins, the old grade button must be harmless too.
        await #expect(throws: OrbitError.self) { try await phone.buryReview(UUID()) }
        try await phone.buryReview(turn.id)
        await #expect(throws: OrbitError.self) { try await phone.grade(turn.id, .good) }
        let packet = try await phone.firstChange()
        for device in [mac, phone] {
            _ = try await device.applyOrbit(1, id: packet.id, body: packet.body, verdict: "accepted")
            let detail = try await device.detail(turn.cardID)
            #expect(detail.queue == -3)
            #expect(detail.reviews == 0 && detail.history.isEmpty)
            #expect(try await device.next(deck.deckId)?.cardID != turn.cardID)
        }
    }
}
