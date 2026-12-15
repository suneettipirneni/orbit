// Swift owns the lifetime of a displayed turn. The shared Rust collection
// owns the relationships between its card, note, template and schedule.
// Keep the watch opaque and local. Turn.CodingKeys excludes it from React.

extension Collection {
    func watchReview(_ cardID: String) throws -> [String: String]? {
        guard orbitLink != nil else { return nil }
        return try call("OrbitSync", ["action": "watchReview", "cardId": cardID]).read("watch")
    }

    func invalidateReview(_ keys: [String]) {
        guard let watch = issued?.watch, !keys.isEmpty else { return }
        let result = try? call("OrbitSync", ["action": "reviewAffected", "watch": watch, "keys": keys])
        // Replay already committed. If the watch cannot be checked,
        // drop the stale answer and let the next refresh issue a new one.
        if result?["affected"] as? Bool != false { issued = nil }
    }
}
