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

    enum Installation { case fresh, rotate, rebuild }

    func install(_ invitation: Data, at target: URL = paired, mode: Installation = .fresh) async throws {
        let replacing = mode != .fresh
        let files = FileManager.default
        guard !busy, files.fileExists(atPath: target.path) == replacing else {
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
        var published = false
        defer { if !published { try? files.removeItem(at: stage) } }
        let (device, pending) = try await invite.claim(at: target)
        let download = SnapshotDownload(invite: device, cache: cache)
        let (link, confirmed) = try await mode == .rebuild
            ? download.restoreClosedProfile(target, in: stage)
            : download.restore(in: stage, previous: previous)
        let id = UUID().uuidString
        try LinkKeychain.save(link, id: id)
        do {
            try Data(id.utf8).write(to: stage.appending(path: "orbit-account"), options: .atomic)
            try await Collection(folder: stage).checkSeed(confirmed)
            try await confirmed?.verifyHistory(link)
            try Task.checkCancellation()
            if mode == .rebuild {
                try await Collection(folder: stage, requiresPairing: true).recoverQueuedChanges()
            }
            if let previous {
                // Recheck after downloading. Swap both directory entries
                // together so a crash can never leave the paired path empty.
                let current = try await Collection(folder: target, requiresPairing: true).rotationHistory()
                guard current == previous else { throw OrbitError("The paired profile changed during rotation.") }
                // Joining a new generation must not silently turn a
                // user's background transfers back on.
                if previous.paused {
                    try Data().write(to: Collection.pauseMarker(in: stage), options: .atomic)
                }
            }
            if replacing {
                try Task.checkCancellation()
                guard renamex_np(stage.path, target.path, UInt32(RENAME_SWAP)) == 0 else {
                    throw OrbitError("Couldn’t switch profiles. Your original collection is still in place.")
                }
            } else {
                try files.moveItem(at: stage, to: target)
            }
            published = true
        } catch {
            LinkKeychain.remove(id)
            throw error
        }
        if let pending { LinkKeychain.remove(pending) }
        try? files.removeItem(at: cache)
    }
}
