import Foundation

extension Collection {
    func orbitJournal(_ payload: String) throws -> String {
        try openIfNeeded()
        return try commitRemote(["action": "journal", "payload": payload, "paired": orbitLink != nil])
    }
}
