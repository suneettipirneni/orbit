import Foundation
import Testing
@testable import OrbitAnki

// Test-only fixture supplied by apps/sync/benchmark-mobile.ts. A physical
// device reads the bundled copy because it cannot access the Mac's paths.
private let receiptFixture: URL? = {
    #if os(iOS)
    Bundle.main.url(forResource: "baseline", withExtension: "anki2")
    #else
    ProcessInfo.processInfo.environment["ORBIT_RECEIPT_FIXTURE"].map { URL(filePath: $0) }
    #endif
}()

struct MobileReceiptTests {
    @Test(.enabled(if: receiptFixture != nil))
    func offlineStudy() async throws {
        let source = try #require(receiptFixture)
        for paired in [false, true] {
            let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
            defer { try? FileManager.default.removeItem(at: folder) }
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try FileManager.default.copyItem(at: source, to: folder.appending(path: "collection.anki2"))
            if paired {
                let seed = Collection(folder: folder)
                try await seed.prepareOfflineStudy()
            }

            let owner = Collection(folder: folder, requiresPairing: paired)
            let session = UUID().uuidString
            var grades = [Double](), edits = [Double]()
            var answers = [String: String]()
            for index in 0..<1000 {
                let turn = try #require(try await owner.next("1"))
                try #require(answers[turn.cardID] == nil)
                let start = DispatchTime.now().uptimeNanoseconds
                let steps = try await owner.grade(turn.id, .easy, session: session)
                grades.append(Double(DispatchTime.now().uptimeNanoseconds - start) / 1_000_000)
                try #require(!steps.isEmpty)

                // Edit the graded card so the next question stays independent.
                // Keep draft lookup and ticket generation outside the timer.
                var draft = try await owner.detail(turn.cardID).draft
                draft.fields[1] = "Mobile receipt \(index)"
                answers[turn.cardID] = draft.fields[1]
                let ticket = UUID().gradeTicket
                let edit = DispatchTime.now().uptimeNanoseconds
                try await owner.save(draft, commandID: ticket)
                edits.append(Double(DispatchTime.now().uptimeNanoseconds - edit) / 1_000_000)
            }
            try await owner.closeShelfForRestart()
            let reader = Collection(folder: folder, requiresPairing: paired)
            try await reader.verifyOfflineStudy(answers, paired: paired)
            try await reader.closeShelfForRestart()
            for (operation, samples) in [("grade", grades), ("note", edits)] {
                let ms = samples.sorted()
                print("Mobile receipts paired=\(paired) \(operation) n=\(ms.count) p95=\(ms[949])ms p99=\(ms[989])ms")
            }
        }
    }
}

private extension Collection {
    func prepareOfflineStudy() throws {
        let key = String(repeating: "a", count: 64)
        try call("OrbitSync", ["action": "enable", "key": key])
        try closeShelfForRestart()
        let link = ["key": key, "token": String(repeating: "b", count: 64),
                    "url": "http://127.0.0.1:4181/v1/changes"]
        try JSONEncoder().encode(link).write(to: folder.appending(path: "orbit-sync.json"))
    }

    func verifyOfflineStudy(_ answers: [String: String], paired: Bool) throws {
        // Ten historical reviews per card. Confirm every edited note is
        // still attached to the exact card that received its eleventh grade.
        let saved = try rows("""
            SELECT CAST(c.id AS TEXT), n.flds
            FROM cards c JOIN notes n ON c.nid=n.id JOIN revlog r ON r.cid=c.id
            WHERE c.reps=11 AND r.ease=4
            """, [])
        var remaining = answers
        for row in saved {
            let card = try #require(row[0] as? String)
            let fields = try #require(row[1] as? String)
            let removed = remaining.removeValue(forKey: card)
            let expected = try #require(removed)
            try #require(fields.hasSuffix("\u{1f}" + expected))
        }
        try #require(remaining.isEmpty)
        if paired {
            try #require(try pendingOperations() == 2000)
        } else {
            try #require(try rows("SELECT name FROM sqlite_schema WHERE name='orbit_outbox'", []).isEmpty)
        }
    }
}
