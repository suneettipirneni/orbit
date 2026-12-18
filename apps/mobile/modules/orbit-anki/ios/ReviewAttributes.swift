struct ReviewAttributes {
    struct ContentState: Codable, Hashable {
        let reviewed: Int
        let remaining: Int

        var progress: Double {
            Double(reviewed) / Double(max(1, reviewed + remaining))
        }
    }
}

#if os(iOS)
import ActivityKit

extension ReviewAttributes: ActivityAttributes {}
#endif
