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
        guard !busy, staged == nil else { throw OrbitError("Pairing is already in progress.") }
        busy = true
        defer { busy = false }
        try await LinkRecovery.restore(invitation, in: target)
    }

    enum Installation { case fresh, rotate, rebuild }

    // The token addresses only this unpublished collection. Neither the
    // Keychain account nor the staging directory crosses the bridge.
    struct Plan: Encodable, Sendable {
        let id: String
        let url: URL
        let confirmed: OrbitInvite.Confirmed?
        let rebuild: Bool
    }

    private struct Stage {
        let plan: Plan
        let db: Collection
        let target, directory, cache: URL
        let account: String
        let pending: String?
        let previous: RotationHistory?
        var checked = false
    }
    private var staged: Stage?

    func prepare(_ invitation: Data, at target: URL = paired, mode: Installation = .fresh) async throws -> Plan {
        let replacing = mode != .fresh
        let files = FileManager.default
        guard !busy, staged == nil, files.fileExists(atPath: target.path) == replacing else {
            throw OrbitError("This device already has an Orbit replica or pairing is in progress.")
        }
        busy = true
        defer { busy = false }
        let invite = try JSONDecoder().decode(OrbitInvite.self, from: invitation)
        try invite.validate()
        if mode == .rotate && invite.version != 2 { throw OrbitError("Choose a new rotation invitation.") }
        if mode == .rebuild {
            guard invite.version == 2, invite.base != nil,
                  try OrbitLink.read(target)?.url == invite.url else {
                throw OrbitError("Choose a fresh snapshot invitation from the original relay.")
            }
        }
        let previous = mode == .rotate ? try await Collection(folder: target, requiresPairing: true).rotationHistory() : nil
        let root = target.deletingLastPathComponent()
        let cache = root.appending(path: ".orbit-\(invite.manifest)")
        // A successful swap leaves the old profile in the staging slot.
        // Give that slot a permanent, unique name. A retry must never
        // clean up an archive containing a user's previous collection.
        let stage = root.appending(path: replacing ? "Orbit Archive " + UUID().uuidString : ".orbit-install")
        try files.createDirectory(at: cache, withIntermediateDirectories: true)
        // A force quit may have left a partial plaintext database. Only the
        // sealed cache is reused, never the previous installation directory.
        if !replacing, files.fileExists(atPath: stage.path) { try files.removeItem(at: stage) }
        try files.createDirectory(at: stage, withIntermediateDirectories: false)
        var prepared = false
        defer { if !prepared { try? files.removeItem(at: stage) } }
        let (device, pending) = try await invite.claim(at: target)
        let download = SnapshotDownload(invite: device, cache: cache)
        let (link, confirmed) = try await mode == .rebuild
            ? download.restoreClosedProfile(target, in: stage)
            : download.restore(in: stage, previous: previous)
        let id = UUID().uuidString
        try LinkKeychain.save(link, id: id)
        let db = Collection(folder: stage, requiresPairing: true)
        do {
            try Data(id.utf8).write(to: stage.appending(path: "orbit-account"), options: .atomic)
            try await db.verifySeedContents(confirmed)
            if mode == .rebuild { try await db.beginSnapshotRecovery() }
            let plan = Plan(id: UUID().uuidString, url: link.url, confirmed: confirmed, rebuild: mode == .rebuild)
            staged = Stage(plan: plan, db: db, target: target, directory: stage, cache: cache,
                           account: id, pending: pending, previous: previous)
            prepared = true
            return plan
        } catch {
            await db.discardSnapshot()
            LinkKeychain.remove(id)
            throw error
        }
    }

    private func stage(_ id: String) throws -> Stage {
        guard let staged, staged.plan.id == id else { throw OrbitError("No matching staged collection.") }
        return staged
    }

    func recoveryStore(_ id: String) throws -> Collection {
        let snapshot = try stage(id)
        guard snapshot.checked, snapshot.plan.rebuild else { throw OrbitError("Recovery unavailable.") }
        return snapshot.db
    }

    func request(_ id: String, headers: [String: String], body: String) async throws -> RelayReply {
        let snapshot = try stage(id)
        guard let receipt = snapshot.plan.confirmed else { throw OrbitError("No confirmed snapshot.") }
        if !snapshot.checked {
            // Before allowing replay, the sole permitted request is a
            // read-only probe at the exact locally verified receipt.
            guard let input = try JSONSerialization.jsonObject(with: Data(body.utf8)) as? Object,
                  input["cursor"] as? Int == receipt.cursor,
                  input["checkpoint"] as? String == receipt.checkpoint,
                  (input["packets"] as? [Object])?.isEmpty == true else {
                throw OrbitError("Invalid snapshot verification request.")
            }
        }
        let reply = try await snapshot.db.relayRequest(0, url: snapshot.plan.url.absoluteString,
                                                        headers: headers, body: body, snapshot: true)
        if reply.status == 200, staged?.plan.id == id { staged?.checked = true }
        return reply
    }

    func finish(_ id: String, publish: Bool) async throws {
        let snapshot = try stage(id)
        staged = nil
        busy = true
        defer { busy = false }
        let files = FileManager.default
        let target = snapshot.target, stage = snapshot.directory
        var installed = false
        defer {
            if !installed {
                LinkKeychain.remove(snapshot.account)
                try? files.removeItem(at: stage)
            }
        }
        guard publish else { await snapshot.db.discardSnapshot(); return }
        do {
            guard snapshot.plan.confirmed == nil || snapshot.checked else {
                throw OrbitError("Verify the snapshot before installing it.")
            }
            try await snapshot.db.finishSnapshot(rebuild: snapshot.plan.rebuild)
        } catch {
            await snapshot.db.discardSnapshot()
            throw error
        }
        if let previous = snapshot.previous {
            let current = try await Collection(folder: target, requiresPairing: true).rotationHistory()
            guard current == previous else { throw OrbitError("The paired profile changed during rotation.") }
            if previous.paused { try Data().write(to: Collection.pauseMarker(in: stage), options: .atomic) }
        }
        try Task.checkCancellation()
        if snapshot.plan.rebuild || snapshot.previous != nil {
            guard renamex_np(stage.path, target.path, UInt32(RENAME_SWAP)) == 0 else {
                throw OrbitError("Couldn’t switch profiles. Your original collection is still in place.")
            }
        } else {
            try files.moveItem(at: stage, to: target)
        }
        installed = true
        if let pending = snapshot.pending { LinkKeychain.remove(pending) }
        try? files.removeItem(at: snapshot.cache)
    }
}
