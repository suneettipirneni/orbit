import Foundation

extension Collection {
    nonisolated func reviewMediaReady(_ names: [String]) -> Bool {
        struct Result: Decodable { let ready: Bool }
        return (try? JSONDecoder().decode(Result.self, from: Backend().data("OrbitProfile", [
            "action": "mediaReady", "folder": folder.path, "names": names,
        ])).ready) ?? false
    }
}
