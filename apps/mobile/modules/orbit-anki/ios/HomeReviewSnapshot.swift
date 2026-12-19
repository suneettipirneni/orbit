import Foundation

// Only the visible side can leave the app. Complex faces travel as one
// rasterized image, never the HTML, template scripts or source media.
// The nonce identifies one widget button state, never a scheduler ticket.
struct HomeReviewSnapshot: Codable, Sendable {
    static let kind = "Orbit.activeReview"
    static var file: URL? {
        WidgetSnapshot.file?.deletingLastPathComponent().appending(path: "active-review-v2.json")
    }

    let nonce: String
    let expires: Date
    let reviewed: Int
    let remaining: Int
    let question: String?
    let answer: String?
    let intervals: [String]
    var revealed = false
    var image: RenderedFace?

    struct RenderedFace: Codable, Sendable {
        let data: Data
        let label: String
        let needsApp: Bool
    }

    static func read(from file: URL?, now: Date = .now) -> Self? {
        guard let file, let data = try? Data(contentsOf: file),
              let entry = try? JSONDecoder().decode(Self.self, from: data),
              entry.expires > now else { return nil }
        return entry
    }

    static func store(_ snapshot: Self?, at file: URL?) throws {
        guard let file else { return }
        guard let snapshot else {
            if FileManager.default.fileExists(atPath: file.path) {
                try FileManager.default.removeItem(at: file)
            }
            return
        }
        let data = try JSONEncoder().encode(snapshot)
        try data.write(to: file, options: [.atomic, .completeFileProtection])
    }
}
