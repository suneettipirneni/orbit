// A collection begins with a common copy (the seed). The relay only
// records what happened *after* that copy. If deck 17 was already in
// the seed, the log may contain "rename 17" but never "create 17".
// Replaying from position zero into an empty file cannot rebuild it.
//
//   local database           link to relay       allowed action
//   new or unpaired          absent              study locally
//   paired                   present             verify key and resume
//   paired                   missing             stop before local edits
//   missing or unpaired      present             stop before enrollment
//
// The link contains the collection key. The database stores a fingerprint
// of that key and its position in the log in a single orbit_stream row.
// Only enrollment on the Mac should create the row. Opening a phone must
// never turn an unrelated library into another copy of that collection.

import Foundation

private struct ReplicaInspection: Decodable {
    enum State: String, Decodable { case local, paired, incomplete }
    let state: State
}

extension Backend {
    func openProfile(in folder: URL, requiresPairing: Bool, recovering: OrbitLink? = nil) throws -> OrbitLink? {
        let database = folder.appending(path: "collection.anki2")
        let media = folder.appending(path: "collection.media")
        let link = try recovering ?? OrbitLink.read(folder)
        // A partial restore can lose both the link and the database.
        // The attachment journal survives separately, so it can still
        // tell us this folder used to belong to a paired collection.
        let journal = folder.appending(path: "orbit-media")
        let hasJournal = FileManager.default.fileExists(atPath: journal.path)
        if (requiresPairing || hasJournal) && link == nil {
            throw OrbitError("Restore the paired profile and its original Orbit Sync keys before studying.")
        }
        // Anki creates a new database when the path is missing or empty.
        // Check first so the user can put the original file back in place.
        if link != nil {
            let info = try? database.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
            guard info?.isRegularFile == true, (info?.fileSize ?? 0) > 0 else {
                throw OrbitError("The paired database is missing or empty. Restore the original collection before studying.")
            }
        }
        // Once a media journal exists, the scanner remembers which
        // pictures this device had. Creating an empty folder would turn
        // a missing directory into an apparent deletion of every picture.
        // A single file missing inside an intact folder is still normal.
        if hasJournal {
            let info = try? media.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
            guard info?.isDirectory == true, info?.isSymbolicLink == false else {
                throw OrbitError("Restore the original collection.media folder before opening this profile.")
            }
        } else {
            try FileManager.default.createDirectory(at: media, withIntermediateDirectories: true)
        }
        _ = try data("OpenCollection", [
            "collectionPath": database.path, "mediaFolderPath": media.path, "mediaDbPath": media.path + ".db2"
        ])

        // Without the link, a paired database could still accept answers
        // but would lack the key needed to queue them for the other devices.
        let inspection = try JSONDecoder().decode(
            ReplicaInspection.self, from: data("OrbitSync", ["action": "inspectReplica"])
        )
        guard let link else {
            guard inspection.state == .local else {
                throw OrbitError("Restore the original Orbit Sync keys for this collection.")
            }
            return nil
        }
        guard inspection.state == .paired else {
            throw OrbitError("This database is missing its Orbit Sync history. Restore the original paired collection.")
        }
        // Rust compares the key fingerprint before installing the hooks
        // that save each grade and its encrypted outbox entry together.
        _ = try data("OrbitSync", ["action": "enable", "key": link.key])
        return link
    }
}
