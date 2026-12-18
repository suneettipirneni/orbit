import Foundation
import Testing
@testable import OrbitAnki

private extension Collection {
    // Install the fault on the same SQLite connection the scheduler uses.
    // TEMP keeps it out of the collection if the test is interrupted.
    func failStudyRestore(_ enabled: Bool) throws {
        let trigger: StaticString = """
            CREATE TEMP TRIGGER fail_restore BEFORE UPDATE ON cards
            WHEN OLD.queue=-1 AND NEW.queue<>-1
            BEGIN SELECT RAISE(ABORT,'restore failed'); END
            """
        _ = try rows(enabled ? trigger : "DROP TRIGGER fail_restore", [])
    }
}

struct StudyPatchTests {
    @Test func failedLocalRestoreKeepsTheOriginalCardsAndHistory() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Collection(folder: folder)
        try await db.seedTestCards()
        let ids = try await db.search("", scope: "", deckID: nil)
        let cards = try await db.studyCards(ids: Array(ids.prefix(2)))
        try #require(cards.count == 2)
        _ = try await db.changeStudyCards([StudyChange(card: cards[0], suspend: true)], incoming: false)
        let refs = cards.map(\.ref)
        let before = try await db.studyCards(refs: refs)
        let historyCount = try await db.history().count
        let patch = before.map { StudyChange(card: $0, suspend: !$0.suspended) }

        try await db.failStudyRestore(true)
        await #expect(throws: OrbitError.self) {
            try await db.changeStudyCards(patch, incoming: true)
        }
        try await db.failStudyRestore(false)
        #expect(try await db.studyCards(refs: refs) == before)
        #expect(try await db.history().count == historyCount)

        // A retry works from the original preview even without a relay.
        let step = try await db.changeStudyCards(patch, incoming: true)
        #expect(try await db.history().count == historyCount + 2)
        try await db.undoStudyChanges(step)
        #expect(try await db.studyCards(refs: refs) == before)
    }
}
