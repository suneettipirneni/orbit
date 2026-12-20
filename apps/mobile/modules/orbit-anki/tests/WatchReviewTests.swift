import Foundation
import Testing
@testable import OrbitAnki

struct WatchReviewTests {
    @Test func gradeOnlyOnceAndKeepSnapshotPrivate() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        let deck = try await db.saveDeck("Biology::Plants")
        try await db.save(NoteDraft(deckID: deck, fields: ["<Moss> & fern", "Plants"], tags: ""))
        guard case let .today(today, decks, library) = await db.watchReply(.today) else {
            Issue.record("Missing Today")
            return
        }
        #expect(today.available == 1)
        #expect(decks.map(\.name) == ["Biology"])
        let context = String(decoding: try JSONEncoder().encode(today), as: UTF8.self)
        #expect(!context.contains("Biology") && !context.contains("Moss"))
        let parent = try #require(decks.first)
        let start = WatchRequest.start(deck: parent.id, library: library)
        guard case .changed = await db.watchReply(.start(deck: parent.id, library: UUID())) else {
            Issue.record("Accepted another library")
            return
        }
        guard case .card(let turn) = await db.watchReply(start) else {
            Issue.record("Missing plain card")
            return
        }
        #expect(turn.question == "<Moss> & fern")
        #expect(turn.answer == "Plants")
        #expect(turn.intervals.count == 4)
        let grade = WatchRequest.grade(token: turn.id, rating: .easy)
        guard case .saved = await db.watchReply(grade),
              case .changed = await db.watchReply(grade),
              case .finished = await db.watchReply(start),
              case .today(let after, _, _) = await db.watchReply(.today) else {
            Issue.record("Unexpected grade or queue state")
            return
        }
        #expect(after.answers == 1)
        #expect(after.available == 0)
    }

    @Test func joinPhoneTurnAndRejectMedia() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        try await db.seedTestCards()
        let media = try await db.saveDeck("Music")
        try await db.save(NoteDraft(deckID: media, fields: ["Listen [sound:a.mp3]", "Tune"], tags: ""))
        guard case let .today(_, decks, library) = await db.watchReply(.today),
              case .usePhone = await db.watchReply(.start(deck: media, library: library)) else {
            Issue.record("Should require phone")
            return
        }
        let id = try #require(decks.first(where: { $0.name == "Astronomy" })?.id)
        let start = WatchRequest.start(deck: id, library: library)
        guard case .card(let turn) = await db.watchReply(start) else {
            Issue.record("Missing card")
            return
        }
        let result = try await db.study(#"{"action":"review","command":{"op":"next","deck":"\#(id)"}}"#)
        let phone = try #require(try await db.issuedID())
        #expect(result.contains(phone.uuidString.lowercased()))
        let question = RemoteFrame(id: phone, action: .question)
        let reveal = WatchRequest.press(RemoteFrame(id: phone, action: .reveal))
        let good = WatchRequest.press(RemoteFrame(id: phone, action: .good))
        let (events, sink) = AsyncStream.makeStream(of: RemoteFrame.self)
        await db.setPhoneReview(question) { sink.yield($0) }
        guard case .mirror(_, nil) = await db.watchReply(.current(includeCard: false)),
              case .mirror(_, .some) = await db.watchReply(.current(includeCard: true)),
              case .mirror(let frame, let mirrored) = await db.watchReply(start),
              case .changed = await db.watchReply(.grade(token: turn.id, rating: .good)),
              case .changed = await db.watchReply(good),
              case .accepted = await db.watchReply(reveal),
              case .changed = await db.watchReply(reveal) else {
            Issue.record("Interrupted phone review or replayed a remote press")
            return
        }
        #expect(frame == question)
        #expect(mirrored?.id == phone.uuidString.lowercased())
        #expect(try await db.issuedID() == phone)
        await db.setPhoneReview(.init(id: phone, action: .answer)) { sink.yield($0) }
        guard case .accepted = await db.watchReply(good),
              case .changed = await db.watchReply(good) else {
            Issue.record("Expected one remote rating")
            return
        }
        sink.finish()
        var actions: [RemoteFrame.Action] = []
        for await press in events { actions.append(press.action) }
        #expect(actions == [.reveal, .good])
        // The screen owns the write. Dispatch alone must not grade the card.
        #expect(try await db.widgetSnapshot().reviewed == 0)
        try await db.grade(phone, .good)
        #expect(try await db.widgetSnapshot().reviewed == 1)
    }

    @Test func formattedCardUsesCurrentSideOnly() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        let deck = try await db.saveDeck("Planets")
        try await db.save(NoteDraft(deckID: deck, fields: ["Earth", "Third"]))
        let page = try await db.study(#"{"action":"review","command":{"op":"next","deck":"\#(deck)"}}"#)
        let token = try #require(try await db.issuedID())
        let html = "<span class='cloze'>[...]</span><img src='earth.png'>"
        await db.replaceTestPage(page.replacingOccurrences(of: "Earth", with: html))
        await db.setPhoneReview(.init(id: token, action: .question)) { _ in }
        guard case let .mirror(_, .some(card)) = await db.watchReply(.current(includeCard: true)) else {
            Issue.record("Expected a formatted presentation")
            return
        }
        #expect(card.formatted && card.question.isEmpty && card.answer.isEmpty)
        let front = WatchFace(token: card.id, answer: false, width: 146)
        let back = WatchFace(token: card.id, answer: true, width: 146)
        #expect(await db.faceSource(front)?.html.contains(html) == true)
        #expect(await db.faceSource(back) == nil)
        await db.setPhoneReview(.init(id: token, action: .answer)) { _ in }
        #expect(await db.faceSource(front) == nil)
        #expect(await db.faceSource(back)?.html.contains("Third") == true)
        try await db.grade(token, .good)
        #expect(await db.faceSource(back) == nil)
    }

    @Test func boundedImageTransfer() throws {
        let face = WatchFace(token: "test", answer: false, width: 146)
        let bytes = Data(repeating: 255, count: 94_000)
        let image = WatchFaceImage(face: face, bytes: bytes, label: String(repeating: "\0", count: 5000))
        var result = Data()
        while result.count < bytes.count {
            let encoded = try image.fragment(offset: result.count).encoded()
            #expect(encoded.count < 65_536)
            guard case let .fragment(chunk, last, _) = try JSONDecoder().decode(WatchReply.self, from: encoded)
            else { Issue.record("Invalid fragment"); return }
            result.append(chunk)
            #expect(last == (result.count == bytes.count))
        }
        #expect(bytes == result)
        let large = WatchFaceImage(face: face, bytes: Data(count: WatchFace.byteLimit + 1), label: "")
        for reply in [image.fragment(offset: -1), image.fragment(offset: bytes.count), large.fragment(offset: 0)] {
            guard case .usePhone = reply else { Issue.record("Invalid image request accepted"); return }
        }
    }

    @Test func mediaIsLocalToCollection() throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let media = folder.appending(path: "collection.media")
        try FileManager.default.createDirectory(at: media, withIntermediateDirectories: true)
        let file = media.appending(path: "Blue world.png")
        try Data([1]).write(to: file)
        try FileManager.default.createSymbolicLink(at: media.appending(path: "link.png"), withDestinationURL: file)
        #expect(WatchFaceSource.mediaFile("/Blue world.png", in: media) == file)
        for invalid in ["/not-here.png", "/../collection.media/Blue world.png", "/link.png", "//", "/."] {
            #expect(WatchFaceSource.mediaFile(invalid, in: media) == nil)
        }
    }

    @Test func bluetoothFramesAreBoundToTheVisibleButtons() {
        let answer = RemoteFrame(id: UUID(), action: .answer)
        for rating in WatchRating.allCases {
            let press = RemoteFrame(id: answer.id, action: .init(rating))
            #expect(press.data.count == 17)
            #expect(RemoteFrame(data: press.data) == press)
            #expect(press.action.rating == rating)
            #expect(answer.accepts(press))
            #expect(!answer.accepts(.init(id: UUID(), action: press.action)))
        }
        #expect(!answer.accepts(.init(id: answer.id, action: .reveal)))
        #expect(RemoteFrame(data: Data()) == nil)
        #expect(RemoteFrame(data: Data(repeating: 255, count: 17)) == nil)
    }
}

private extension Collection {
    func replaceTestPage(_ page: String) { phonePage = page }
}
