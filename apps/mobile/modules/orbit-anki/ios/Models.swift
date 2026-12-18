import Foundation

struct OrbitError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

struct LibraryItems: Codable, Sendable {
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
    let newCount, learnCount, reviewCount, totalIncludingChildren: Int
    let filtered: Bool
    var id: String { deckId }
    var due: Int { newCount + learnCount + reviewCount }
    var branch: [Deck] { [self] + children.flatMap(\.branch) }
}
