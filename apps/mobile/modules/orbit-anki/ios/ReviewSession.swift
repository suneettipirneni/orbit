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
    var lastLocalTurn: UUID?
    var receipts: [(step: Int?, entry: Object)] = []
}

extension UUID {
    // Use the UUID already issued to the renderer. No timestamp or card
    // content has to cross the bridge a second time to locate a receipt.
    var gradeTicket: String { uuidString.replacingOccurrences(of: "-", with: "").lowercased() }
}

extension Collection {
    // nil means we cannot prove this tap committed. Temporary proof
    // can expire even when the answer is still on disk. An empty
    // list means they did, but this owner cannot offer an undo. A new
    // process may already have reused the old step for a different card.
    func gradeResult(_ token: UUID, _ grade: Grade, session: String) throws -> [Int]? {
        let result = try call("OrbitSync", ["action": "gradeCommand", "commandId": token.gradeTicket])
        guard let entry = result["entry"] as? Object,
              let index = Grade.allCases.firstIndex(of: grade),
              entry["rating"] as? Int == index + 1 else { return nil }
        guard let operation = entry["operationId"] as? String else {
            // A temporary receipt proves the grade, but it can only
            // offer Undo for the latest turn in this exact reviewer.
            guard orbitLink == nil, reviewSession?.id == session,
                  reviewSession?.lastLocalTurn == token, let step = entry["step"] as? Int,
                  let steps = try? reviewSteps(), steps.first == step else { return [] }
            return steps
        }
        guard let current = reviewSession, current.id == session,
              let latest = current.receipts.last, latest.entry["operationId"] as? String == operation,
              let step = latest.step, let steps = try? reviewSteps(), steps.first == step else { return [] }
        return steps
    }

    func rememberRating(session: String, token: UUID, step: Int?, stamp: Int, card: String,
                        grade: Grade, operation: String?) {
        if reviewSession?.id != session { reviewSession = ReviewSession(id: session) }
        if orbitLink == nil {
            // The local reviewer already owns its running count. Keep
            // just one token for recovery and skip remote recounts.
            reviewSession?.lastLocalTurn = token
            reviewSession?.complete = false
            return
        }
        guard let cardID = Int(card), let index = Grade.allCases.firstIndex(of: grade) else { return }
        var entry: Object = ["id": stamp, "cardId": cardID, "rating": index + 1]
        // The paired answer returns the exact packet saved in its own
        // transaction. A later upload can retire it without losing its ID.
        guard let operation else {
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
