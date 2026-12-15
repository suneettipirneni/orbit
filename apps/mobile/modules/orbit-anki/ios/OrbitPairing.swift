// Treat pairing like installing a new library while another is open.
// The current review must keep its original database even if a new copy
// finishes downloading halfway through an answer.
//
//   invitation -> claim -> restore in staging -> verify -> install
//   active profile -------------------------------------> unchanged
//
// A restart gives the new collection its own review session and cursor.

import Foundation

// Pairing has its own actor so the active collection stays usable throughout
// the download. Switch profiles only on a cold start, after validation.
actor OrbitPairing {
    static let shared = OrbitPairing()
    static let paired = URL.applicationSupportDirectory.appending(path: "Orbit Paired")
    private var busy = false

    func recover(_ invitation: Data, at target: URL = paired) async throws {
        guard !busy else { throw OrbitError("Pairing is already in progress.") }
        busy = true
        defer { busy = false }
        try await LinkRecovery.restore(invitation, in: target)
    }

    func install(_ invitation: Data, at target: URL = paired) async throws {
        let files = FileManager.default
        guard !busy, !files.fileExists(atPath: target.path) else {
            throw OrbitError("This device already has an Orbit replica or pairing is in progress.")
        }
        busy = true
        defer { busy = false }
        let invite = try JSONDecoder().decode(OrbitInvite.self, from: invitation)
        try invite.validate()
        let root = target.deletingLastPathComponent()
        let cache = root.appending(path: ".orbit-\(invite.manifest)")
        let stage = root.appending(path: ".orbit-install")
        try files.createDirectory(at: cache, withIntermediateDirectories: true)
        // A force quit may have left a partial plaintext database. Only the
        // sealed cache is reused, never the previous installation directory.
        if files.fileExists(atPath: stage.path) { try files.removeItem(at: stage) }
        try files.createDirectory(at: stage, withIntermediateDirectories: false)
        defer { try? files.removeItem(at: stage) }
        let (device, pending) = try await invite.claim(at: target)
        let link = try await SnapshotDownload(invite: device, cache: cache).restore(in: stage)
        let id = UUID().uuidString
        try LinkKeychain.save(link, id: id)
        do {
            try Data(id.utf8).write(to: stage.appending(path: "orbit-account"), options: .atomic)
            try await Collection(folder: stage).checkSeed()
            try Task.checkCancellation()
            try files.moveItem(at: stage, to: target)
        } catch {
            LinkKeychain.remove(id)
            throw error
        }
        if let pending { LinkKeychain.remove(pending) }
        try? files.removeItem(at: cache)
    }
}

extension Collection {
    fileprivate func checkSeed() throws {
        let state = try call("OrbitSync", ["action": "status"])
        guard state["cursor"] as? Int == 0, state["pending"] as? Int == 0,
              state["conflicts"] as? Int == 0,
              try rows("PRAGMA quick_check", []).first?.first as? String == "ok" else {
            throw OrbitError("The snapshot is damaged or contains unconfirmed changes.")
        }
        try call("CloseCollection")
    }
}
