// A new enrollment begins at zero. Joining it as a replacement is safe
// only when the previous device has no local work and reached the same
// history as the Mac. Rust supplies the durable cursors and queue state.
//
//    old device     key + collection receipt + media receipt
//                                  |
//    new manifest   new key -> expected predecessor tag
//
// The tag is inside the authenticated manifest. Previous members also
// know the old key, so the invitation still has to come from the owner.

import CryptoKit
import Foundation

struct RotationHistory: Sendable, Equatable {
    struct Receipt: Sendable, Equatable {
        let cursor: Int
        let checkpoint: String

        init(_ page: Object, _ state: Object) throws {
            cursor = try page.read("cursor")
            checkpoint = try page.read("checkpoint")
            guard cursor >= 0, OrbitLink.validID(checkpoint),
                  state["cursor"] as? Int == cursor, state["pending"] as? Int == 0,
                  state["conflicts"] as? Int == 0 else {
                throw OrbitError("Sync pending changes and resolve conflicts before switching keys.")
            }
        }
    }

    let paused: Bool
    let key: String
    let collection: Receipt
    let media: Receipt

    func verify(_ manifest: OrbitInvite.Manifest) throws {
        // Match the publisher's exact newline-delimited ASCII encoding.
        // Equal cursors can disagree about the order of accepted changes.
        let message = ["Orbit/rotation/v1", manifest.key, String(collection.cursor),
                       collection.checkpoint, String(media.cursor), media.checkpoint].joined(separator: "\n")
        let tag = HMAC<SHA256>.authenticationCode(for: Data(message.utf8), using: SymmetricKey(data: Data(key.utf8)))
        guard manifest.key != key, manifest.predecessor == tag.map({ String(format: "%02x", $0) }).joined() else {
            throw OrbitError("The invitation doesn’t match this collection’s last sync. Check with the owner.")
        }
    }
}

extension Collection {
    func rotationHistory() async throws -> RotationHistory {
        try OrbitMedia.checkJournal(in: folder)
        try openIfNeeded()
        defer { _ = try? call("CloseCollection") }
        guard let link = orbitLink, try attachmentCount() == 0 else {
            throw OrbitError("Finish saving attachments before switching keys.")
        }
        let page = try call("OrbitSync", ["action": "pending", "limit": 1])
        let state = try call("OrbitSync", ["action": "status"])
        let collection = try RotationHistory.Receipt(page, state)
        let media = try await transfers.rotationReceipt(link)
        return RotationHistory(paused: try transfersPaused(), key: link.key, collection: collection, media: media)
    }
}
