import Foundation
@testable import OrbitAnki

extension UUID {
    var gradeTicket: String { uuidString.replacingOccurrences(of: "-", with: "").lowercased() }
}

enum Grade: String, Sendable { case again, hard, good, easy }

struct Turn: Decodable, Sendable {
    let id: UUID
    let cardID, deckName: String
    let face: CardDetail.Content
    let remaining, generation: Int
    let counts: [Int]
    let intervals: [String]
    let watched: Bool
}

struct ReviewProgress: Decodable, Sendable { let answers, retainedAnswers: Int }
struct ReviewRefresh: Decodable, Sendable {
    let turn: Turn?
    let steps: [Int]
    let queuedCardID: String?
    let progress: ReviewProgress?
}

extension Collection {
    private func reviewResult<T: Decodable>(_ command: Object) throws -> T {
        try JSONDecoder().decode(T.self, from: review(command))
    }
    func next(_ deckID: String) throws -> Turn? {
        struct View: Decodable { let turn: Turn? }
        let page: View = try reviewResult(["op":"next","deck":deckID])
        return page.turn
    }
    func issuedID() throws -> UUID? { try reviewResult(["op":"current"]) }
    func refreshReview(_ deckID: String, preserving token: UUID?, session: String? = nil) throws -> ReviewRefresh {
        try reviewResult(["op":"refresh","deck":deckID,"token":token?.uuidString as Any,"session": session as Any])
    }
    func reviewProgress(_ session: String) throws -> ReviewProgress? {
        try reviewResult(["op":"progress","session":session])
    }
    @discardableResult
    func grade(_ token: UUID, _ grade: Grade, session: String? = nil) throws -> [Int] {
        struct Receipt: Decodable { let steps: [Int] }
        let receipt: Receipt = try reviewResult(["op":"grade","token":token.uuidString,"grade":grade.rawValue,"session":session as Any])
        return receipt.steps
    }
    func gradeResult(_ token: UUID, _ grade: Grade, session: String) throws -> [Int]? {
        try reviewResult(["op":"result","token":token.uuidString,"grade":grade.rawValue,"session":session])
    }
    func undoReview(_ step: Int) throws { _ = try review(["op":"undo","step":step]) }
    func buryReview(_ token: UUID) throws { _ = try review(["op":"bury","token":token.uuidString]) }
}

extension Collection {
    func review(_ command: Object) throws -> Data {
        try studyData(["action": "review", "command": command])
    }
    func reviewSteps() throws -> [Int] { try call("OrbitReviewSteps").read("steps") }
    func undo() throws { try call("Undo"); widgetsChanged() }
}
