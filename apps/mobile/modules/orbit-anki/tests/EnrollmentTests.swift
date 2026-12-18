import Foundation
import Testing
@testable import OrbitAnki

struct EnrollmentTests {
    @Test func copyLocalLibrary() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let local = Collection(folder: folder)
        let deck = try await local.saveDeck("Planets")
        try await local.save(NoteDraft(deckID: deck, fields: ["Planet?", "Mars"]))
        let cover = #"{"tone":"iris","scene":"city","symbol":"art","lettering":"mono"}"#
        try await local.saveCover(deck, json: cover)
        #expect(try await local.libraryItems().orbitDeckCovers[deck]?.scene == "city")
        let media = folder.appending(path: "collection.media/planet.jpg")
        try Data(repeating: 30, count: 1048577).write(to: media)
        let stage = folder.appending(path: "stage")
        let url = URL(string: "https://example.com/v1/changes")!
        try await local.prepareEnrollment(url, in: stage)
        let plan = try String(contentsOf: stage.appending(path: "plan"), encoding: .utf8)
        let profile = stage.appending(path: "profile")
        let owner = try Enrollment.read(profile)
        try owner.invite.validate()
        #expect(!plan.contains(owner.owner))
        #expect(!plan.contains(owner.invite.secret.base64EncodedString()))
        #expect(!plan.contains(owner.invite.token))
        // Use the normal receiver against the actual ciphertext. The
        // temporary objects folder plays the role of a fully warm cache.
        let download: Object = ["invite": try owner.invite.bridgeValue(), "cache": stage.appending(path: "objects").path]
        let restored = stage.appending(path: "restored")
        try FileManager.default.createDirectory(at: restored, withIntermediateDirectories: false)
        struct Result: Decodable { let link: OrbitLink }
        let data = try Backend().data("OrbitProfile", ["action": "restoreSnapshot", "stage": restored.path, "download": download])
        let link = try JSONDecoder().decode(Result.self, from: data).link
        #expect(try link.key == OrbitLink.read(profile)?.key)
        #expect(try Data(contentsOf: restored.appending(path: "collection.media/planet.jpg")) == Data(contentsOf: media))
        let paired = Collection(folder: profile, requiresPairing: true)
        #expect(try await paired.next(deck) != nil)
        try await paired.saveCover(deck, json: "null")
        #expect(try await paired.libraryItems().orbitDeckCovers[deck] == nil)
        #expect(try await local.libraryItems().orbitDeckCovers[deck]?.scene == "city")
        #expect(try await local.orbitLocalStatus() == "null")
    }
}
