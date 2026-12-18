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
    func verifySeedContents(_ confirmed: OrbitInvite.Confirmed?) throws {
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
