import Foundation
import Testing
#if os(iOS)
import UIKit
#endif
@testable import OrbitAnki

struct HomeWidgetTests {
    @Test func visibleSideOnly() throws {
        let file = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: file) }
        let face = HomeReviewTurn.Face(front: "A &amp; B", back: "A &amp; B\n<hr id=answer>\nA pair")
        let turn = HomeReviewTurn(id: "private-ticket", remaining: 3, intervals: ["1m","3m","10m","4d"], face: face)
        let front = turn.snapshot(reviewed: 1, revealed: false)
        try HomeReviewSnapshot.store(front, at: file)
        let json = try String(contentsOf: file, encoding: .utf8)
        #expect(!json.contains("private-ticket") && !json.contains("A pair"))
        #expect(HomeReviewSnapshot.read(from: file)?.question == "A & B")
        #expect(HomeReviewSnapshot.read(from: file, now: front.expires) == nil)
        let back = turn.snapshot(reviewed: 1, revealed: true)
        #expect(back.nonce != front.nonce)
        #expect(back.answer == "A pair")
        try HomeReviewSnapshot.store(nil, at: file)
        #expect(!FileManager.default.fileExists(atPath: file.path))
    }

    @Test func longAnswerDoesNotChangeQuestionLayout() {
        let prompt = String(repeating: "Compare the two orbits. ", count: 10).trimmingCharacters(in: .whitespaces)
        let face = HomeReviewTurn.Face(front: prompt, back: prompt + "<hr id=answer><b>Secret</b>")
        let turn = HomeReviewTurn(id: "test", remaining: 1, intervals: [], face: face)
        let front = turn.snapshot(reviewed: 0, revealed: false)
        #expect(front.question == prompt && front.answer == nil)
        #expect(turn.snapshot(reviewed: 0, revealed: true).question == nil)
    }

    @Test func densePlainTextSurvivesWithoutAnImage() throws {
        let question = String(repeating: "Which orbit? ", count: 26) + "Why?"
        let answer = String(repeating: "At perihelion. ", count: 23) + "End."
        let face = HomeReviewTurn.Face(front: question, back: question + "<hr id=answer>" + answer)
        let turn = HomeReviewTurn(id: "test", remaining: 1, intervals: ["1m"], face: face)
        let front = turn.snapshot(reviewed: 0, revealed: false)
        #expect(front.question == question && front.answer == nil && front.intervals.isEmpty)
        let back = turn.snapshot(reviewed: 0, revealed: true)
        let data = try JSONEncoder().encode(back)
        let decoded = try JSONDecoder().decode(HomeReviewSnapshot.self, from: data)
        #expect(decoded.question == question && decoded.answer == answer)
        #expect(decoded.image == nil && decoded.intervals == ["1m"])
    }

    @Test func richCardsUseTheRenderer() {
        for text in ["<img src=\"star.png\">", "[sound:voice.mp3]", "\\(x\\)", "<script>1</script>",
                     String(repeating: "x", count: 8193)] {
            #expect(HomeReviewTurn.Face(front: "Why?", back: "Why?<hr id=answer>" + text).sides == nil)
        }
        #expect(HomeReviewTurn.Face(front: "Why?", back: "Different<hr id=answer>Yes").sides == nil)
    }

    @Test func widgetAdvancesOneTurnAndSupportsAppUndo() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        let deck = try await db.saveDeck("Astronomy")
        try await db.save(NoteDraft(deckID: deck, fields: ["A", "Alpha"]))
        try await db.save(NoteDraft(deckID: deck, fields: ["B", "Beta"]))
        let first = try #require(try await db.next(deck))
        await db.setPhoneReview(RemoteFrame(id: first.id, action: .answer)) { _ in }
        let session = first.id.uuidString
        let result = try await db.gradeFromHome(deck: deck, session: session, token: session, grade: "easy")
        let second = try #require(result.next)
        #expect(second.remaining == 1)
        #expect(second.face?.sides != nil)
        guard case .changed = await db.watchReply(.press(RemoteFrame(id: first.id, action: .easy))) else {
            Issue.record("The Watch accepted a stale grade after the widget advanced")
            return
        }
        let nextID = try #require(UUID(uuidString: second.id))
        await db.setPhoneReview(RemoteFrame(id: nextID, action: .question)) { _ in }
        guard case .mirror(_, let card) = await db.watchReply(.current(includeCard: true)) else {
            Issue.record("The widget lost the Watch mirror")
            return
        }
        #expect(card?.id == second.id)
        #expect(try await db.issuedID() == UUID(uuidString: second.id))
        #expect(try await db.gradeResult(first.id, .easy, session: session) == result.steps)
        // A replayed intent must never advance past the newly issued card.
        await #expect(throws: (any Error).self) {
            try await db.gradeFromHome(deck: deck, session: session, token: session, grade: "easy")
        }
        #expect(try await db.issuedID() == UUID(uuidString: second.id))
        try await db.undoReview(try #require(result.steps.first))
        #expect(try await db.next(deck)?.remaining == 2)
    }

    #if os(iOS)
    @MainActor @Test func preparedAnswersStayPrivateAndFollowTheCurrentTurn() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer {
            HomeReview.reset()
            try? FileManager.default.removeItem(at: folder)
        }
        let db = Collection(folder: folder)
        func show(_ word: String) throws {
            let state: [String: Any] = [
                "deck": "test", "session": "test", "reviewed": 0, "revealed": false,
                "turn": ["id": word, "remaining": 2, "intervals": ["1m"],
                         "face": ["front": "Question", "back": "<b>\(word)</b>"]] as [String: Any]
            ]
            let json = String(decoding: try JSONSerialization.data(withJSONObject: state), as: UTF8.self)
            HomeReview.update(activity: "test", json: json, db: db) { _ in }
        }
        try show("First")
        await HomeReview.installationChanged(activity: "test", enabled: true)
        let stale = try #require(HomeReview.snapshot)
        try show("Second")
        await HomeReview.perform(nonce: stale.nonce, action: "reveal")
        let question = try #require(HomeReview.snapshot)
        #expect(question.question == "Question" && question.image == nil && question.answer == nil)
        await HomeReview.perform(nonce: question.nonce, action: "reveal")
        #expect(HomeReview.snapshot?.image?.label == "Second")
        try show("Third")
        let next = try #require(HomeReview.snapshot)
        await HomeReview.perform(nonce: next.nonce, action: "reveal")
        #expect(HomeReview.snapshot?.image?.label == "Third")
    }

    @MainActor @Test func richCardFitsTheWholeSideAndHidesTheAnswer() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let diagram = #"<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"><rect width="90" height="60" fill="red"/></svg>"#
        try Data(diagram.utf8).write(to: folder.appending(path: "test figure.svg"))
        let face = HomeReviewTurn.Face(
            front: #"<b>Find</b> \(x^2\) <span class="cloze">[…]</span><img src="test%20figure.svg" alt="Diagram">"#,
            back: "<strong>Secret</strong>" + String(repeating: "<p>Explanation</p>", count: 15))
        let front = try await HomeReviewRenderer().render(face, revealed: false, media: folder)
        let first = try #require(front)
        #expect(!first.data.isEmpty && !first.needsApp)
        #expect(first.label.contains("Find") && first.label.contains("Diagram"))
        #expect(!first.label.contains("Secret") && !first.label.contains("\\("))
        let back = try await HomeReviewRenderer().render(face, revealed: true, media: folder)
        let answer = try #require(back)
        #expect(answer.label.contains("Secret"))
        #expect(answer.label.components(separatedBy: "Explanation").count == 16)
        let full = try #require(UIImage(data: answer.data)?.cgImage)
        #expect(full.height > 360 && full.height <= 1024)
        #expect(full.width <= 640)
        let mask = #"<img src="test%20figure.svg"><div class="cloze" data-shape="rect" data-left="0.5" data-top="1" data-angle="5000" data-width="0.5" data-height="1"></div>"#
        let masked = try await HomeReviewRenderer().render(.init(front: mask, back: ""), revealed: false, media: folder)
        let diagramFace = try #require(masked)
        #expect(!diagramFace.needsApp)
        // The left half is masked pink, the right half stays red. Check
        // pixels so a missing overlay cannot pass as a valid screenshot.
        let image = try #require(UIImage(data: diagramFace.data)?.cgImage)
        let context = try #require(CGContext(data: nil, width: 320, height: 100, bitsPerComponent: 8,
                                             bytesPerRow: 1280, space: CGColorSpaceCreateDeviceRGB(),
                                             bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(image, in: CGRect(x: 0, y: 0, width: 320, height: 100))
        let pixels = try #require(context.data).assumingMemoryBound(to: UInt8.self)
        #expect((100...190).contains(pixels[50 * 1280 + 50 * 4 + 1]))
        #expect(pixels[50 * 1280 + 170 * 4 + 1] < 20)
        for html in ["[sound:test.mp3]", "<img src='missing.png'>", "Question [[type:Back]]"] {
            let result = try await HomeReviewRenderer().render(.init(front: html, back: ""), revealed: false, media: folder)
            #expect(result?.needsApp == true)
        }
    }

    @MainActor @Test func activeReviewButtonsAreSingleUse() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer {
            HomeReview.reset()
            try? FileManager.default.removeItem(at: folder)
        }
        let db = Collection(folder: folder)
        let deck = try await db.saveDeck("Music")
        try await db.save(NoteDraft(deckID: deck, fields: ["Beats in a waltz?", "Three"]))
        let turn = try #require(try await db.next(deck))
        let state: [String: Any] = [
            "deck": deck, "session": turn.id.uuidString, "reviewed": 0, "revealed": false,
            "turn": ["id": turn.id.uuidString, "remaining": 1, "intervals": turn.intervals,
                     "face": ["front": turn.face.front, "back": turn.face.back]] as [String: Any]
        ]
        let json = String(decoding: try JSONSerialization.data(withJSONObject: state), as: UTF8.self)
        var events = [String]()
        HomeReview.update(activity: "test", json: json, db: db) { events.append($0["action"] as! String) }
        let front = try #require(HomeReview.snapshot)
        await HomeReview.perform(nonce: front.nonce, action: "easy")
        #expect(events.isEmpty)
        await HomeReview.perform(nonce: front.nonce, action: "reveal")
        let back = try #require(HomeReview.snapshot)
        #expect(back.answer == "Three")
        await HomeReview.perform(nonce: front.nonce, action: "easy")
        #expect(events == ["reveal"])
        await HomeReview.perform(nonce: back.nonce, action: "easy")
        await HomeReview.perform(nonce: back.nonce, action: "easy")
        #expect(events == ["reveal", "easy"])
        #expect(HomeReview.snapshot == nil)
        #expect(try await db.issuedID() == nil)
    }
    #endif
}
