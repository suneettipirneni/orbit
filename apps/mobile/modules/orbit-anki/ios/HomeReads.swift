import Foundation

// Read-only bridge. Keep SQL and command names fixed; JS supplies only
// bound clock values. No grade, screen, or query-cache policy lives here.
extension Collection {
    func libraryItems() throws -> LibraryItems {
        let data = try studyData(["action": "library"])
        return try JSONDecoder().decode(LibraryItems.self, from: data)
    }

    func decks() throws -> [Deck] {
        struct Tree: Decodable { let children: [Deck] }
        let data = try self.data("DeckTree", ["now": Int(Date.now.timeIntervalSince1970)])
        return try JSONDecoder().decode(Tree.self, from: data).children
    }

    struct Timing: Decodable, Sendable { let today, cutoff: Int }

    func studyTiming() throws -> Timing {
        try JSONDecoder().decode(Timing.self, from: studyData(["action": "timing"]))
    }

    struct Totals: Codable, Sendable {
        let ratings: [Int]
        let milliseconds: Int
        var count: Int { ratings.reduce(0, +) }
    }

    func reviewDays(_ boundaries: [Int]) throws -> [Totals] {
        try JSONDecoder().decode([Totals].self, from: studyData([
            "action": "reviewDays", "boundaries": boundaries,
        ]))
    }

    func scheduledCounts(today: Int, cutoff: Int) throws -> [[Int]] {
        try JSONDecoder().decode([[Int]].self, from: studyData([
            "action": "scheduledCounts", "today": today, "cutoff": cutoff
        ]))
    }
}
