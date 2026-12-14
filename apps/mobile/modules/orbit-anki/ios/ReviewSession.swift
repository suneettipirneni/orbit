import Foundation

struct ReviewProgress: Encodable, Sendable {
    let answers: Int
    let retainedAnswers: Int
}

// One reviewer owns the actor's issued turn. Its receipts outlive the undo
// stack, so expiring an inverse does not subtract a legitimate answer.
struct ReviewSession {
    let id: String
    var complete = true
    var receipts: [(step: Int?, entry: Object)] = []
}

extension Collection {
    func rememberRating(session: String, step: Int?, stamp: Int, card: String, grade: Grade) {
        guard orbitLink != nil, let cardID = Int(card),
              let index = Grade.allCases.firstIndex(of: grade) else { return }
        if reviewSession?.id != session { reviewSession = ReviewSession(id: session) }
        var entry: Object = ["id": stamp, "cardId": cardID, "rating": index + 1]
        // AnswerCard has already committed. Never turn a failed receipt
        // lookup into a failed grade or invite a duplicate tap.
        guard let proof = try? call("OrbitSync", ["action": "reviewReceipt", "entry": entry]),
              let operation = proof["operationId"] as? String else {
            // Keep the UI's local count for the rest of this session.
            // Recounting only the next receipts would erase earlier grades.
            reviewSession?.complete = false
            return
        }
        entry["operationId"] = operation
        reviewSession?.receipts.append((step, entry))
    }

    // Resolve the same batches as the desktop summary. This runs on a
    // remote review change, never on the path to the next question.
    func reviewProgress(_ session: String?) throws -> ReviewProgress? {
        guard let current = reviewSession, current.id == session, current.complete else { return nil }
        var answers = 0
        var retained = 0
        for offset in stride(from: 0, to: current.receipts.count, by: 500) {
            let batch = current.receipts[offset...].prefix(500).map { $0.entry }
            let states: [String] = try call("OrbitSync", ["action": "reviewLog", "entries": batch])
                .read("states")
            for state in states {
                switch state {
                case "live", "covered", "restored": answers += 1
                case "conflict": retained += 1
                case "missing": break
                default: throw OrbitError("Unexpected review receipt.")
                }
            }
        }
        return ReviewProgress(answers: answers, retainedAnswers: retained)
    }
}
