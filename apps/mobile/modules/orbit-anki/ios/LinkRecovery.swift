// After a device restore the collection may survive while the device-only
// Keychain item does not. Keep the account reference and both queues intact.
//
//   fresh invitation -> new device grant -> authenticated seed manifest
//                                                   |
//   local collection + attachment journal -> Rust checks the key against both
//                                                   |
//                                      add missing Keychain item
//
// No token crosses the JS bridge. A locked Keychain throws, so a temporary
// inability to read it can never authorize replacing a working session.

import Foundation

enum LinkRecovery {
    static func missingAccount(in folder: URL) throws -> String? {
        let id = try String(contentsOf: folder.appending(path: "orbit-account"), encoding: .utf8)
        guard UUID(uuidString: id) != nil else { throw OrbitError("Invalid Orbit account reference.") }
        return try LinkKeychain.lookup(id) == nil ? id : nil
    }

    static func restore(_ invitation: Data, in folder: URL) async throws {
        guard let account = try missingAccount(in: folder) else {
            throw OrbitError("This collection still has its Orbit Sync keys.")
        }
        let invite = try JSONDecoder().decode(OrbitInvite.self, from: invitation)
        try invite.validate()
        guard invite.version == 2 else { throw OrbitError("Choose a fresh single-use invitation.") }
        let journal = folder.appending(path: "orbit-media")
        let files = FileManager.default
        // Before the first scan, a seed inventory may be all we have.
        // After initialization it can never reconstruct an unsent upload.
        let initialized = files.fileExists(atPath: journal.appending(path: "journal.initialized").path)
        let state = try? journal.appending(path: "state.sqlite")
            .resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        if state == nil && !initialized {
            let seed = try? journal.appending(path: "seed.json").resourceValues(forKeys: [.isRegularFileKey])
            guard seed?.isRegularFile == true else { throw OrbitError("Missing initial attachment inventory.") }
        } else if state?.isRegularFile != true || (state?.fileSize ?? 0) == 0 {
            throw OrbitError("Restore the original attachment journal first.")
        }

        // Retain the pending credential on failure so the same invitation
        // can resume even if the relay already accepted the first request.
        let (device, pending) = try await invite.claim(at: folder)
        let cache = URL.temporaryDirectory.appending(path: UUID().uuidString)
        try files.createDirectory(at: cache, withIntermediateDirectories: false)
        defer { try? files.removeItem(at: cache) }
        let (_, link) = try await SnapshotDownload(invite: device, cache: cache).manifestAndLink()
        try verifyCollection(folder, link: link)
        try await OrbitMedia(folder: folder).verifyJournal(link)
        try Task.checkCancellation()
        guard try missingAccount(in: folder) == account else {
            throw OrbitError("The selected profile changed during recovery.")
        }
        // SecItemAdd also rejects a competing writer after the last check.
        try LinkKeychain.save(link, id: account)
        if let pending { LinkKeychain.remove(pending) }
    }

    private static func verifyCollection(_ folder: URL, link: OrbitLink) throws {
        let backend = try Backend()
        _ = try backend.openProfile(in: folder, requiresPairing: true, recovering: link)
        _ = try backend.data("CloseCollection", [:])
    }
}
