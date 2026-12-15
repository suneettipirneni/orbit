import Foundation
import Testing
@testable import OrbitAnki

private struct SchedulingSample: Decodable {
    struct Change: Decodable {
        let cursor: Int
        let id, body, verdict: String
    }

    let scenario, deckId, key: String
    let database: Data
    let changes: [Change]
    let benchmark: SchedulingBenchmark?

    // Use a new copy for each path. Undoing an answer restores the card
    // but leaves local sync history, so reusing one copy could hide bugs.
    func open(in root: URL) throws -> Collection {
        let folder = root.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try database.write(to: folder.appending(path: "collection.anki2"))
        // Pair so each answer also produces an encrypted operation. No
        // worker contacts this placeholder endpoint during the test.
        let link = ["key": key, "token": String(repeating: "b", count: 64),
                    "url": "http://127.0.0.1:4181/v1/changes"]
        try JSONEncoder().encode(link).write(to: folder.appending(path: "orbit-sync.json"))
        return Collection(folder: folder, requiresPairing: true)
    }
}

extension Collection {
    // Match scheduling/comparison.ts. Keep SQL local to the test binary.
    // Return immutable bytes so a mutable SQLite result never crosses
    // the actor boundary and no sync work can interleave these reads.
    func schedulingSnapshot() throws -> Data {
        let script = try call("GetConfigString", ["key": "CARD_STATE_CUSTOMIZER"])
        #expect((script["val"] as? String ?? "").isEmpty)
        return try JSONSerialization.data(withJSONObject: [
            "cards": try rows("""
                SELECT id,nid,did,ord,type,queue,due,ivl,factor,reps,lapses,left,odue,odid,flags,data
                FROM cards ORDER BY id
                """, []),
            "reviews": try rows("SELECT id,cid,ease,ivl,lastIvl,factor,time,type FROM revlog ORDER BY id", []),
            "decks": try rows("SELECT id,hex(common) FROM decks ORDER BY id", [])
        ], options: [.sortedKeys])
    }
}

struct SchedulingParityTests {
    //                              capture 1      capture 2
    //   seed --> Mac packets ---> apply grade --> apply undo
    //        \-> iOS reviewer --> tap rating  --> tap undo
    //
    // The host checks both captures against independent stock Anki runs.
    // A remote answer also makes the turn the user was reading obsolete.
    private func replay(_ sample: SchedulingSample, in root: URL) async throws -> [Data] {
        let phone = try sample.open(in: root)
        let open = try #require(try await phone.next(sample.deckId))
        var captures = [Data]()
        for change in sample.changes {
            let applied = try await phone.applyOrbit(change.cursor, id: change.id, body: change.body,
                                                     verdict: change.verdict)
            try #require(applied)
            if change.cursor == 1 {
                await #expect(throws: OrbitError.self) { _ = try await phone.grade(open.id, .easy) }
            }
            captures.append(try await phone.schedulingSnapshot())
        }
        let restored = try #require(try await phone.next(sample.deckId))
        #expect(restored.cardID == open.cardID && restored.id != open.id)
        try await phone.closeShelfForRestart()
        return captures
    }

    private func direct(_ sample: SchedulingSample, in root: URL) async throws -> [Data] {
        let phone = try sample.open(in: root)
        let turn = try #require(try await phone.next(sample.deckId))
        let steps = try await phone.grade(turn.id, sample.scenario == "rollover" ? .again : .easy)
        let graded = try await phone.schedulingSnapshot()
        try await phone.undoReview(try #require(steps.first))
        let undone = try await phone.schedulingSnapshot()
        try await phone.closeShelfForRestart()
        return [graded, undone]
    }

    @Test(.enabled(if: ProcessInfo.processInfo.environment["ORBIT_TEST_SCHEDULING"] != nil))
    func schedulingParity() async throws {
        let endpoint = try #require(ProcessInfo.processInfo.environment["ORBIT_TEST_SCHEDULING"])
        let url = try #require(URL(string: endpoint))
        try #require(url.host == "127.0.0.1")
        let (bytes, _) = try await URLSession.shared.data(from: url)
        let samples = try JSONDecoder().decode([SchedulingSample].self, from: bytes)
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        var results = [Object]()
        for sample in samples {
            let received = try await replay(sample, in: root)
            var row: Object = ["scenario": sample.scenario,
                               "replay": try received.map { try JSONSerialization.jsonObject(with: $0) }]
            // iOS uses the result of the Mac's custom rule without
            // installing or executing the script on this device.
            if sample.scenario != "custom" {
                let authored = try await direct(sample, in: root)
                row["direct"] = try authored.map { try JSONSerialization.jsonObject(with: $0) }
            }
            if let benchmark = sample.benchmark {
                let phone = try sample.open(in: root)
                let measurements = try await phone.measureScheduling(benchmark)
                try await phone.closeShelfForRestart()
                row["timing"] = try JSONSerialization.jsonObject(with: measurements)
            }
            results.append(row)
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let report = try JSONSerialization.data(withJSONObject: results)
        let (_, response) = try await URLSession.shared.upload(for: request, from: report)
        #expect((response as? HTTPURLResponse)?.statusCode == 204)
    }
}
