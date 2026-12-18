import Foundation
import Testing
@testable import OrbitAnki

struct SchedulingBenchmark: Decodable, Sendable {
    let stamp: Int64
    let iterations: Int
}

extension Collection {
    // Match apps/sync/test/scheduling/baseline.ts at the native call
    // boundary. The ordinary parity test separately covers review tickets
    // and receipts. No network or view work belongs inside these timers.
    //
    //   prepare -> [AnswerCard] -> inspect -> [Undo] -> inspect
    //                timed                     timed
    //
    // The first pair of snapshots is sent back for comparison with stock
    // Anki. All later pairs must match it, even as the outbox grows.
    func measureScheduling(_ sample: SchedulingBenchmark) throws -> Data {
        try #require(sample.iterations == 1000)
        var reference = [Data]()
        var grades = [Double]()
        var undos = [Double]()
        for index in 0...sample.iterations {
            let queue: [Object] = try call("GetQueuedCards", ["fetchLimit": 1]).read("cards")
            let top = try #require(queue.first)
            let card: Object = try top.read("card")
            let states: Object = try top.read("states")
            let id: String = try card.read("id")
            let current: Object = try states.read("current")
            let easy: Object = try states.read("easy")
            let answer: Object = [
                "cardId": id, "currentState": current, "newState": easy,
                "rating": "EASY", "answeredAtMillis": String(sample.stamp),
                "millisecondsTaken": 1280
            ]
            let start = DispatchTime.now().uptimeNanoseconds
            try call("AnswerCard", answer)
            let grade = DispatchTime.now().uptimeNanoseconds - start
            let graded = try schedulingSnapshot()
            let undoStart = DispatchTime.now().uptimeNanoseconds
            try call("Undo")
            let undo = DispatchTime.now().uptimeNanoseconds - undoStart
            let cycle = [graded, try schedulingSnapshot()]
            if index == 0 {
                reference = cycle
                continue
            }
            try #require(cycle == reference)
            grades.append(Double(grade) / 1_000_000)
            undos.append(Double(undo) / 1_000_000)
        }
        let count = try rows("SELECT count(*) FROM orbit_outbox", []).first?.first as? Int
        try #require(count == 2 * (sample.iterations + 1))
        let report: Object = [
            "grade": grades, "undo": undos,
            "cycle": try reference.map { try JSONSerialization.jsonObject(with: $0) }
        ]
        return try JSONSerialization.data(withJSONObject: report)
    }
}
