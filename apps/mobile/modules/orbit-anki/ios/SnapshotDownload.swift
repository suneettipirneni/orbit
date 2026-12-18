// A new device starts with the original database or a confirmed copy
// through a later log position. Both use the original attachment list.
// The manifest describes the ordered pieces needed to rebuild each file.
// An object ID identifies an encrypted piece. The final file digest
// identifies the assembled file. Check both so a damaged or incomplete
// download cannot become the database used for the first review.

import CryptoKit
import Foundation

struct OrbitInvite: Codable, Sendable {
    let version: Int
    let url: URL
    let token: String
    let manifest: String
    let secret: Data
    let base: String?

    func validate() throws {
        try OrbitLink.validate(url, token: token)
        guard version == 1 || version == 2, secret.count == 32, OrbitLink.validID(manifest),
              base.map(OrbitLink.validID) ?? true else {
            throw OrbitError("Invalid Orbit invitation.")
        }
    }

    struct File: Codable, Sendable {
        let background: Bool?
        let name: String
        let size: Int
        let sha256: String
        let chunks: [String]
    }

    // A later collection snapshot retains the original media seed. The
    // parent digest connects the owner-issued invitation to that enrollment.
    struct Confirmed: Codable, Sendable {
        let base: String
        let cursor: Int
        let checkpoint: String
    }

    static func writeInventory(_ media: [File], in folder: URL) throws {
        let inventory = media.map { file -> Object in
            var entry: Object = ["name": file.name, "sha256": file.sha256]
            // Rust distinguishes an unfinished download from an installed
            // file whose original can be recovered privately after deletion.
            if file.size > 0 {
                entry[file.background == true ? "chunks" : "recoveryChunks"] = file.chunks
                entry["size"] = file.size
            }
            return entry
        }
        let journal = folder.appending(path: "orbit-media")
        try FileManager.default.createDirectory(at: journal, withIntermediateDirectories: false)
        try JSONSerialization.data(withJSONObject: inventory).write(to: journal.appending(path: "seed.json"), options: .atomic)
    }

    struct Manifest: Codable, Sendable {
        let confirmed: Confirmed?
        let version: Int
        let key: String
        let predecessor: String?
        let database: File
        let media: [File]
    }
}

extension SHA256.Digest {
    var hex: String { map { String(format: "%02x", $0) }.joined() }
}

struct SnapshotDownload {
    let invite: OrbitInvite
    let cache: URL
    private static let limit = 8 * 1024 * 1024

    // Cache ciphertext by digest. A corrupt cached chunk is replaceable,
    // while the manifest still authenticates its expected content and order.
    private func object(_ id: String, kind: String) async throws -> Data {
        try Task.checkCancellation()
        guard OrbitLink.validID(id) else { throw OrbitError("Invalid snapshot identifier.") }
        let file = cache.appending(path: id)
        let bytes: Data
        if let saved = try? Data(contentsOf: file), SHA256.hash(data: saved).hex == id {
            bytes = saved
        } else {
            let url = invite.url.deletingLastPathComponent().appending(path: "objects").appending(path: id)
            var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
            request.setValue("Bearer " + invite.token, forHTTPHeaderField: "Authorization")
            let (data, response) = try await URLSession.shared.data(for: request, delegate: RelaySession.shared)
            guard (response as? HTTPURLResponse)?.statusCode == 200,
                  (28...Self.limit).contains(data.count), SHA256.hash(data: data).hex == id else {
                throw OrbitError("Couldn’t verify the download. Choose the same invitation to retry.")
            }
            try data.write(to: file, options: .atomic)
            bytes = data
        }
        return try AES.GCM.open(AES.GCM.SealedBox(combined: bytes),
                                using: SymmetricKey(data: invite.secret),
                                authenticating: Data("Orbit/seed/v1/\(kind)".utf8))
    }

    func install(_ file: OrbitInvite.File, in folder: URL) async throws {
        let name = file.name
        guard !name.isEmpty, name != ".", name != "..", !name.contains("/"),
              !name.contains("\\"), !name.contains(":"), !name.utf8.contains(0) else {
            throw OrbitError("Unsupported filename in Orbit snapshot.")
        }
        let target = folder.appending(path: name)
        // Exclusive creation catches case and Unicode collisions on this device.
        try Data().write(to: target, options: .withoutOverwriting)
        if file.background == true {
            guard !name.hasPrefix("."), file.size > 0, OrbitLink.validID(file.sha256),
                  !file.chunks.isEmpty, file.chunks.allSatisfy(OrbitLink.validID) else {
                throw OrbitError("Invalid initial attachment.")
            }
            return
        }
        let handle = try FileHandle(forWritingTo: target)
        defer { try? handle.close() }
        var hash = SHA256()
        var size = 0
        for id in file.chunks {
            let data = try await object(id, kind: "chunk")
            size += data.count
            guard size <= file.size else { throw OrbitError("Unexpected snapshot size.") }
            hash.update(data: data)
            try handle.write(contentsOf: data)
        }
        guard size == file.size, hash.finalize().hex == file.sha256 else {
            throw OrbitError("The downloaded file did not match the snapshot.")
        }
        try handle.synchronize()
    }

    // Recovery needs the authenticated key but already has a newer
    // database. Keep installation separate so it cannot reset the queue.
    func manifestAndLink() async throws -> (OrbitInvite.Manifest, OrbitLink) {
        let bytes = try await object(invite.manifest, kind: "manifest")
        let manifest = try JSONDecoder().decode(OrbitInvite.Manifest.self, from: bytes)
        guard manifest.confirmed?.base == invite.base else {
            throw OrbitError("The snapshot belongs to another enrollment.")
        }
        if let receipt = manifest.confirmed {
            guard receipt.cursor > 0, OrbitLink.validID(receipt.checkpoint) else {
                throw OrbitError("Invalid snapshot receipt.")
            }
        }
        guard manifest.version == 1, manifest.database.background != true, manifest.database.name == "collection.anki2" else {
            throw OrbitError("Unsupported Orbit snapshot.")
        }
        let deferred = manifest.media.filter { $0.background == true }
        let secret = deferred.isEmpty ? nil : invite.secret.map { String(format: "%02x", $0) }.joined()
        let link = OrbitLink(key: manifest.key, token: invite.token, url: invite.url, seedKey: secret)
        try link.validate()
        return (manifest, link)
    }

    func restore(in folder: URL, previous: RotationHistory? = nil) async throws -> (OrbitLink, OrbitInvite.Confirmed?) {
        let (manifest, link) = try await manifestAndLink()
        try previous?.verify(manifest)
        let deferred = manifest.media.filter { $0.background == true }
        try await install(manifest.database, in: folder)
        let media = folder.appending(path: "collection.media")
        try FileManager.default.createDirectory(at: media, withIntermediateDirectories: false)
        for file in manifest.media { try await install(file, in: media) }
        // All names have passed exclusive creation on the target filesystem.
        // Remove the reservations before exposing the new collection.
        for file in deferred { try FileManager.default.removeItem(at: media.appending(path: file.name)) }
        try OrbitInvite.writeInventory(manifest.media, in: folder)
        if !deferred.isEmpty {
            try await OrbitMedia(folder: folder).verifySeed(link, count: deferred.count)
        }
        return (link, manifest.confirmed)
    }
}
