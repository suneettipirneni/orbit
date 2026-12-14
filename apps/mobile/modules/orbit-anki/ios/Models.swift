import Foundation

struct OrbitError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

struct LibraryItems: Decodable, Sendable {
    let orbitDeckCovers: [String: DeckArt]
    let savedFilters: [String: String]
    let flagLabels: [String: String]
}

struct DeckArt: Codable, Sendable {
    let tone, scene, symbol, lettering: String
}

struct Deck: Identifiable, Codable, Sendable {
    let deckId: String
    let name: String
    var children: [Deck]
    var art: DeckArt?

    mutating func decorate(_ covers: [String: DeckArt]) {
        art = covers[deckId]
        for index in children.indices { children[index].decorate(covers) }
    }
    let newCount, learnCount, reviewCount, totalIncludingChildren: Int
    let filtered: Bool
    var id: String { deckId }
    var due: Int { newCount + learnCount + reviewCount }
    var branch: [Deck] { [self] + children.flatMap(\.branch) }
}

struct Day: Identifiable, Encodable, Sendable {
    let date: Date
    var id: Date { date }
    var ratings = [0, 0, 0, 0]
    var count: Int { ratings.reduce(0, +) }
    var seconds = 0
}

struct Library: Encodable, Sendable {
    var decks: [Deck] = []
    var days: [Day] = []
    var forecast: [Int] = []
    var savedSearches: [String: String] = [:]
    var flagLabels: [String: String] = [:]
    var all: [Deck] { decks.flatMap(\.branch) }
    var total: Int { decks.reduce(0) { $0 + $1.totalIncludingChildren } }
}

struct DeckNameChanged: Error, Encodable, Sendable {
    let saved: String
}

struct NoteDraft: Codable, Sendable {
    var id: String?
    var deckID: String
    var labels = ["Front", "Back"]
    var fields = ["", ""]
    var tags = ""
    var revision: NoteRevision?
}

struct CardPage: Encodable, Sendable {
    let rows: [CardRow]
    let total: Int
    let cursor: String?
}

struct CardRow: Identifiable, Encodable, Sendable {
    let id, deck, title: String
    let marked: Bool
    let queue: Int
}

struct Face: Encodable, Sendable {
    let front, back, css: String
    let media: URL
}

struct ReviewEntry: Encodable, Sendable {
    let timestamp, rating, milliseconds: Int
}

struct CardDetail: Encodable, Sendable {
    let face: Face
    let draft: NoteDraft
    let noteType, template: String?
    let reviews, queue, interval, lapses: Int
    let deck: String
    let history: [ReviewEntry]
}

enum Grade: String, CaseIterable, Identifiable, Encodable, Sendable {
    case again, hard, good, easy
    var id: String { rawValue }
}

struct Turn: Identifiable, Encodable, Sendable {
    let id = UUID()
    let cardID: String
    var deckName: String
    let face: Face
    var remaining: Int
    var counts: [Int]
    var intervals: [String]
    let dependencies: ReviewDependencies?
    let started = ContinuousClock.now
    enum CodingKeys: CodingKey { case id, cardID, deckName, face, remaining, intervals, counts }
}
