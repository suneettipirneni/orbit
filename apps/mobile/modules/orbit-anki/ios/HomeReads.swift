import Foundation

// Read-only bridge. Keep SQL and command names fixed; JS supplies only
// bound clock values. No grade, screen, or query-cache policy lives here.
extension Collection {
    func libraryItems() throws -> LibraryItems {
        let data = try self.data("OrbitSync", ["action": "libraryItems"])
        return try JSONDecoder().decode(LibraryItems.self, from: data)
    }

    func decks() throws -> [Deck] {
        struct Tree: Decodable { let children: [Deck] }
        let data = try self.data("DeckTree", ["now": Int(Date.now.timeIntervalSince1970)])
        return try JSONDecoder().decode(Tree.self, from: data).children
    }

    struct Timing: Encodable, Sendable {
        let today, cutoff: Int
    }

    func studyTiming() throws -> Timing {
        let timing = try call("SchedTimingToday")
        let cutoff: String = try timing.read("nextDayAt")
        guard let seconds = Int(cutoff) else { throw OrbitError("Invalid study day.") }
        return Timing(today: try timing.read("daysElapsed"), cutoff: seconds)
    }

    struct Totals: Codable, Sendable {
        let ratings: [Int]
        let milliseconds: Int
        var count: Int { ratings.reduce(0, +) }
    }

    func reviewDays(_ boundaries: [Int]) throws -> [Totals] {
        try JSONDecoder().decode([Totals].self, from: data("OrbitSync", [
            "action": "reviewDays", "boundaries": boundaries,
        ]))
    }

    // Group at the database so the bridge transfers at most one row per
    // day. Anki's DB proxy clears undo for statements not starting in SELECT.
    func scheduledCounts(today: Int, cutoff: Int) throws -> [[Int]] {
        return try rows("""
            SELECT day, count(*) FROM (
              SELECT queue, CASE WHEN due > 1000000000 THEN CAST((due - ?) / 86400 AS INTEGER)
                ELSE due - ? END AS day FROM (
                  SELECT queue, CASE WHEN odid != 0 THEN odue ELSE due END AS due
                  FROM cards WHERE type != 0 AND queue != -1
                )
            ) WHERE day BETWEEN 0 AND 6
              AND (day > 0 OR queue NOT IN (-2, -3)) GROUP BY day
            """, [cutoff, today]).map { row in
            guard let counts = row as? [Int] else { throw OrbitError("Invalid schedule.") }
            return counts
        }
    }
}
