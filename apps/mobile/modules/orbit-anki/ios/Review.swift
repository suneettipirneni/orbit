import Foundation

struct ReviewRefresh: Encodable, Sendable {
    let turn: Turn?
    let steps: [Int]
    let queuedCardID: String?
    let progress: ReviewProgress?
}

extension Collection {
    func reviewSteps() throws -> [Int] {
        try call("OrbitReviewSteps").read("steps")
    }

    // Return the queue and its undo steps in one actor turn. This includes
    // the last answer of a session, when there is no next card to display.
    func refreshReview(_ deckID: String, preserving token: UUID?,
                       session: String? = nil) throws -> ReviewRefresh {
        let (turn, queued) = try readTurn(deckID, preserving: token)
        return ReviewRefresh(turn: turn, steps: try reviewSteps(), queuedCardID: queued,
                             progress: try? reviewProgress(session))
    }

    private func queue(prefetch: Bool = false) throws -> (Object, [Int])? {
        let result = try call("GetQueuedCards", ["fetchLimit": prefetch ? 3 : 1])
        let cards: [Object] = try result.read("cards")
        if prefetch {
            let texts: [String] = cards.compactMap { item in
                guard let card = item["card"] as? Object, let nid = card["noteId"] as? String else { return nil }
                return try? rows("SELECT flds FROM notes WHERE id=?", [nid]).first?.first as? String
            }
            transfers.prioritize(texts)
        }
        guard let top = cards.first else { return nil }
        let count: [Int] = try ["newCount", "learningCount", "reviewCount"].map {
            try result.read($0)
        }
        return (top, count)
    }

    func next(_ deckID: String) throws -> Turn? {
        try readTurn(deckID, preserving: nil).0
    }

    private func readTurn(_ deckID: String, preserving token: UUID?) throws -> (Turn?, String?) {
        // A late bridge request for a previous screen must never consume a
        // newer turn already issued to the reviewer.
        if let token, let issued, token != issued.id { return (nil, issued.cardID) }
        // A schedule change can rebuild Anki's queue. Keep the reading
        // timer and revealed face only while the same turn remains valid.
        let previous = issued
        issued = nil
        if try call("GetCurrentDeck")["id"] as? String != deckID {
            // Anki can fall back to Default after a remote deletion.
            // Finish this review without starting an unrelated queue.
            guard try !rows("SELECT 1 FROM decks WHERE id=?", [deckID]).isEmpty else {
                return (nil, nil)
            }
            try call("SetCurrentDeck", ["did": deckID])
        }
        guard let (top, count) = try queue(prefetch: orbitLink != nil) else { return (nil, nil) }
        let card: Object = try top.read("card")
        let id: String = try card.read("id")
        // Leave the replacement unissued. Only an explicit next() starts
        // its timer, even when an edit left the same card on top.
        if token != nil && previous?.cardID != id { return (nil, id) }
        let context: Object = try top.read("context")
        let intervals: [String] = try call("DescribeNextStates", top.read("states")).read("vals")
        guard intervals.count == 4 else { throw OrbitError("Missing review intervals.") }
        let deckName: String = try context.read("deckName")
        if var turn = previous, turn.id == token, turn.cardID == id {
            turn.deckName = deckName
            turn.counts = count
            turn.remaining = count.reduce(0, +)
            turn.intervals = intervals
            issued = turn
            return (turn, id)
        }
        let turn = try Turn(cardID: id, deckName: deckName, face: render(id),
                            remaining: count.reduce(0, +), counts: count, intervals: intervals,
                            watch: watchReview(id))
        issued = turn
        return (turn, id)
    }

    // The Rust watch belongs to this presentation and stays out of React.
    private func watchReview(_ cardID: String) throws -> [String: String]? {
        guard orbitLink != nil else { return nil }
        return try call("OrbitSync", ["action": "watchReview", "cardId": cardID]).read("watch")
    }

    // A ticket identifies this presentation of a card. If another
    // device has changed the queue, a late tap must not act on the
    // next question. Both actions validate and write in one actor turn.
    private func currentTurn(_ token: UUID) throws -> (Turn, Object, Object) {
        guard let turn = issued, turn.id == token, let (top, _) = try queue(),
              let card = top["card"] as? Object, card["id"] as? String == turn.cardID else {
            throw OrbitError("This card has changed. Reopen the deck.")
        }
        return (turn, top, card)
    }

    func buryReview(_ token: UUID) throws {
        let (turn, _, _) = try currentTurn(token)
        // Use the ordinary scheduler operation. This queue change follows
        // the card across devices, with no AnswerCard or rating receipt.
        try call("BuryOrSuspendCards", ["cardIds": [turn.cardID], "mode": "BURY_USER"])
        issued = nil
        widgetsChanged()
    }

    @discardableResult
    func grade(_ token: UUID, _ grade: Grade, session: String? = nil) throws -> [Int] {
        let (turn, top, card) = try currentTurn(token)
        let states: Object = try top.read("states")
        var current: Object = try states.read("current")
        current["customData"] = card["customData"]
        let elapsed = turn.started.duration(to: .now).components
        let ms = elapsed.seconds * 1000 + elapsed.attoseconds / 1_000_000_000_000_000
        let previous = (card["reps"] as? Int) ?? 0
        // Resolve local clock collisions in the same actor turn as the grade.
        let now = Int(Date.now.timeIntervalSince1970 * 1000)
        let stamp: Int = try call("OrbitSync", ["action": "answerTime", "now": now]).read("stamp")
        var answer: Object = [
            "cardId": turn.cardID, "currentState": current,
            "newState": try states.read(grade.rawValue) as Object, "rating": grade.rawValue.uppercased(),
            "answeredAtMillis": String(stamp),
            "millisecondsTaken": min(ms, 60_000)
        ]
        let operation: String?
        // A React session can lose the bridge reply even when the
        // user has never paired this collection. Only paired commands
        // produce an upload ID, but both can recover the local answer.
        if orbitLink != nil || session != nil {
            answer["commandId"] = token.gradeTicket
            operation = try call("OrbitAnswerCard", answer)["operationId"] as? String
        } else {
            try call("AnswerCard", answer)
            operation = nil
        }
        // A receipt lookup failure must never invite retrying a committed grade.
        let steps = (try? reviewSteps()) ?? []
        if let session {
            rememberRating(session: session, token: token, step: steps.first, stamp: stamp, card: turn.cardID,
                           grade: grade, operation: operation)
        }
        if let step = steps.first, let ref = try? studyCards(ids: [turn.cardID]).first?.ref {
            try? record([HistoryEvent(ref: ref, field: "Reviews", before: String(previous),
                                      after: String(previous + 1), source: grade.rawValue.capitalized)], step: step)
        }
        issued = nil
        widgetsChanged()
        return steps
    }

    func undoReview(_ step: Int) throws {
        // A sync or another local command can land between render and tap.
        // No await between checking this receipt and applying its inverse.
        guard try reviewSteps().first == step else {
            throw OrbitError("This rating can no longer be undone.")
        }
        try undo()
    }

    func undo() throws {
        let result = try call("Undo")
        if let step = result["counter"] as? Int {
            recordUndo(step)
            if reviewSession?.receipts.last?.step == step { reviewSession?.receipts.removeLast() }
        }
        issued = nil
        widgetsChanged()
    }
}
