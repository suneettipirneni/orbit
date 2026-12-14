import ActivityKit

struct ReviewAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        let reviewed: Int
        let remaining: Int

        var progress: Double {
            Double(reviewed) / Double(max(1, reviewed + remaining))
        }
    }
}
