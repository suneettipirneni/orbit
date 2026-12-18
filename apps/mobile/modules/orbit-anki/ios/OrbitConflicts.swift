import Foundation

extension Collection {
    // Only the three inbox operations are available here. A card ID stays
    // decimal text until this point so even 64-bit IDs survive JavaScript.
    func orbitJournal(_ payload: String) throws -> String {
        try openIfNeeded()
        guard var input = try JSONSerialization.jsonObject(with: Data(payload.utf8)) as? Object,
              let action = input["action"] as? String else { throw OrbitError("Invalid journal request.") }
        switch action {
        case "uploadStatus":
            guard orbitLink != nil else { return "null" }
        case "inspectConflicts":
            if let value = input["cardId"] {
                guard let text = value as? String, let id = Int64(text), id > 0 else {
                    throw OrbitError("Invalid review card.")
                }
                input["cardId"] = id
            }
        case "resolveConflict": break
        default: throw OrbitError("Unsupported journal request.")
        }
        guard orbitLink != nil else { throw OrbitError("No paired collection.") }
        if action == "resolveConflict" { return try commitRemote(input) }
        return String(decoding: try data("OrbitSync", input), as: UTF8.self)
    }
}
