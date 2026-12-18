// Recovery is available only while the paired collection is closed.
// The live app stays on the original local library for this entire run.
//
//    paired folder               staging folder
//    collection + WAL ---------> stranded.sqlite (read original queue)
//    media + journal ----------> media + journal (keep independent cursor)
//    signed snapshot ----------> collection.anki2 (apply relay decisions)
//                                     |
//                          swap only after the final receipt
//
// The paired folder becomes an archive. If the app stops before the swap,
// the original IDs make uploads safe to repeat with the same invitation.
import Foundation

extension SnapshotDownload {
    func restoreClosedProfile(_ source: URL, in stage: URL) async throws -> (OrbitLink, OrbitInvite.Confirmed?) {
        let (manifest, link) = try await manifestAndLink()
        guard let position = manifest.confirmed, let old = try OrbitLink.read(source),
              old.key == link.key, old.url == link.url,
              old.seedKey == nil || old.seedKey == link.seedKey else {
            throw OrbitError("Choose a confirmed snapshot from the same enrollment.")
        }
        try OrbitMedia.checkJournal(in: source)
        try await install(manifest.database, in: stage)
        let files = FileManager.default
        for name in ["collection.media", "orbit-media"] {
            let item = source.appending(path: name)
            let info = try item.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
            guard info.isDirectory == true, info.isSymbolicLink != true else {
                throw OrbitError("Restore the original attachment folders first.")
            }
            try files.copyItem(at: item, to: stage.appending(path: name))
        }
        // A closed profile can still have committed rows in a WAL after
        // a force quit. SQLite rebuilds its shared-memory index on open.
        for suffix in ["", "-wal", "-journal"] {
            let file = source.appending(path: "collection.anki2" + suffix)
            if !suffix.isEmpty && !files.fileExists(atPath: file.path) { continue }
            guard try file.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else {
                throw OrbitError("Restore the original paired database first.")
            }
            try files.copyItem(at: file, to: stage.appending(path: "stranded.sqlite" + suffix))
        }
        if files.fileExists(atPath: Collection.pauseMarker(in: source).path) {
            try Data().write(to: Collection.pauseMarker(in: stage), options: .atomic)
        }
        try await OrbitMedia(folder: stage).verifyJournal(link)
        return (link, position)
    }
}

extension Collection {
    func verifySeedContents(_ confirmed: OrbitInvite.Confirmed?) throws {
        var input: Object = ["action": "verify"]
        if let confirmed {
            input["confirmed"] = ["cursor": confirmed.cursor, "checkpoint": confirmed.checkpoint] as Object
        }
        try call("OrbitProfile", input)
    }

    func beginSnapshotRecovery() throws {
        try call("OrbitSync", ["action": "beginRecovery"])
    }

    func recoveryPending() throws -> String {
        let bytes = try data("OrbitSync", ["action": "recoveryPending"])
        return String(decoding: bytes, as: UTF8.self)
    }

    func finishSnapshot(rebuild: Bool) throws {
        if rebuild {
            // Rust refuses to finish if any stranded operation is unresolved.
            try call("OrbitSync", ["action": "finishRecovery"])
            try FileManager.default.removeItem(at: folder.appending(path: "stranded.sqlite"))
        }
        try call("CloseCollection")
    }

    func discardSnapshot() {
        _ = try? call("CloseCollection")
    }
}
