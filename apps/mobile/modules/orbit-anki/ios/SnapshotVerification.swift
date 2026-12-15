// Pairing checks the private copy before the directory becomes visible.
//
//   ordinary seed     -> position zero, no pending or conflicting edits
//   confirmed prefix  -> saved receipt == manifest == relay at N
//                                                   |
//                                  first normal sync reads N+1 onward
//
// The relay can only check the ordering of encrypted operations. Rust
// owns the saved receipt and outbox. Neither side can substitute for the
// other when an operator accidentally restores a different history.

import Foundation

extension Collection {
    func checkSeed(_ confirmed: OrbitInvite.Confirmed?) throws {
        try openIfNeeded()
        do {
            try verifySeedContents(confirmed)
        } catch {
            _ = try? call("CloseCollection")
            throw error
        }
        try call("CloseCollection")
    }

    private func verifySeedContents(_ confirmed: OrbitInvite.Confirmed?) throws {
        let state = try call("OrbitSync", ["action": "status"])
        // A logged conflict is shared history. It can appear on a new
        // device even though that device has no edits of its own.
        guard state["cursor"] as? Int == (confirmed?.cursor ?? 0),
              state["pending"] as? Int == 0,
              confirmed != nil || state["conflicts"] as? Int == 0,
              try rows("PRAGMA quick_check", []).first?.first as? String == "ok" else {
            throw OrbitError("The snapshot is damaged or contains unconfirmed changes.")
        }
        if let confirmed {
            let page = try call("OrbitSync", ["action": "pending", "limit": 1])
            guard page["cursor"] as? Int == confirmed.cursor,
                  page["checkpoint"] as? String == confirmed.checkpoint,
                  (page["packets"] as? [Object])?.isEmpty == true else {
                throw OrbitError("The snapshot receipt doesn’t match the downloaded collection.")
            }
        }
    }
}

extension OrbitInvite.Confirmed {
    func verifyHistory(_ link: OrbitLink) async throws {
        // A receipt check must never publish work. Build an empty upload
        // explicitly and leave any returned changes for normal sync.
        let request = try RelayExchange(link: link, pending: [
            "cursor": cursor, "checkpoint": checkpoint, "packets": [Object]()
        ], wait: false)
        do {
            guard try await request.page() != nil else { throw CancellationError() }
        } catch RelayError.historyMismatch {
            throw OrbitError("The relay has a different sync history. Check with the owner before retrying.")
        }
    }
}
