import Foundation

// Aggregate widgets never include card or deck content. Active Review has a separate, expiring file.
struct WidgetSnapshot: Codable, Equatable, Sendable {
    let dayStart, nextDay: Date
    let newCards, learning, review: Int
    let answers: [Int]
    let studySeconds: Int
    let forecast: [Int]

    var available: Int { newCards + learning + review }
    var reviewed: Int { answers.last ?? 0 }

    static var file: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.app.orbitflashcards.mobile")?
            .appending(path: "study-v1.json")
    }

    static func read(from file: URL?) -> WidgetSnapshot? {
        guard let file, let data = try? Data(contentsOf: file),
              let snapshot = try? JSONDecoder().decode(Self.self, from: data),
              snapshot.answers.count == 7, snapshot.forecast.count == 7 else { return nil }
        return snapshot
    }

    func isCurrent(at date: Date) -> Bool {
        dayStart <= date && date < nextDay
    }
}
