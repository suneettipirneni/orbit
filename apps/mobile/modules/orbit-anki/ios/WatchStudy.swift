import Foundation

// Only Today travels via persistent application context. Decks and cards
// require a live request to the phone and never enter the shared widget file.
struct WatchToday: Codable, Sendable {
    let updated, nextDay: Date
    let newCards, learning, review, answers, studySeconds: Int
    var available: Int { newCards + learning + review }

    static let contextKey = "orbit.today.v1"
}

struct WatchDeck: Codable, Identifiable, Sendable {
    let id, name: String
    let available: Int
}

struct WatchCard: Codable, Sendable {
    let id, question, answer: String
    let remaining: Int
    let intervals: [String]
    var formatted = false
}

struct WatchFace: Codable, Equatable, Sendable {
    let token: String
    let answer: Bool
    let width: Int
    static let byteLimit = 2_000_000
}

enum WatchRating: String, Codable, CaseIterable, Sendable {
    case again, hard, good, easy
}

enum WatchRequest: Codable, Sendable {
    case today
    case current(includeCard: Bool)
    case press(RemoteFrame)
    case start(deck: String, library: UUID)
    case face(WatchFace, offset: Int)
    case grade(token: String, rating: WatchRating)
}

enum WatchReply: Codable, Sendable {
    case today(WatchToday, decks: [WatchDeck], library: UUID)
    case card(WatchCard)
    case fragment(Data, last: Bool, label: String)
    case finished
    case usePhone
    case mirror(RemoteFrame, WatchCard?)
    case accepted
    case changed
    case unavailable
    case saved

    func encoded() throws -> Data {
        // A base64 image can contain a long run of slashes. Escaping
        // those would double the payload and exceed the message limit.
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.withoutEscapingSlashes]
        return try encoder.encode(self)
    }
}
