import CryptoKit
import Foundation

// Inverse of SnapshotDownload. Hash plaintext only inside the encrypted
// manifest. Object names hash the sealed bytes, so the relay cannot tell
// whether two people study from the same file.
struct SeedWriter {
    let objects: URL
    let secret = SymmetricKey(size: .bits256)

    func put(_ bytes: Data, kind: String) throws -> String {
        let box = try AES.GCM.seal(bytes, using: secret, authenticating: Data("Orbit/seed/v1/\(kind)".utf8))
        guard let sealed = box.combined, sealed.count <= 8 * 1024 * 1024 else {
            throw OrbitError("This snapshot exceeds the server’s size limit.")
        }
        let id = SHA256.hash(data: sealed).hex
        try sealed.write(to: objects.appending(path: id), options: .withoutOverwriting)
        return id
    }

    func store(_ file: URL) throws -> OrbitInvite.File {
        let input = try FileHandle(forReadingFrom: file)
        defer { try? input.close() }
        var sha = SHA256()
        var size = 0
        var chunks = [String]()
        while let part = try input.read(upToCount: 1024 * 1024), !part.isEmpty {
            sha.update(data: part)
            size += part.count
            chunks.append(try put(part, kind: "chunk"))
        }
        return .init(background: nil, name: file.lastPathComponent, size: size,
                     sha256: sha.finalize().hex, chunks: chunks)
    }

    func snapshot(_ folder: URL, key: String) throws -> String {
        let files = FileManager.default
        let source = folder.appending(path: "collection.media")
        let media = try files.contentsOfDirectory(at: source, includingPropertiesForKeys: nil).map { file in
            let info = try file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            guard info.isRegularFile == true, info.isSymbolicLink != true,
                  !file.lastPathComponent.contains(where: { ":\\".contains($0) }) else {
                throw OrbitError("Unsupported item in collection.media.")
            }
            return try store(file)
        }
        let journal = folder.appending(path: "orbit-media")
        try files.createDirectory(at: journal, withIntermediateDirectories: false)
        let inventory = media.map { file -> Object in
            var row: Object = ["name": file.name, "sha256": file.sha256]
            if file.size > 0 {
                row["size"] = file.size
                row["recoveryChunks"] = file.chunks
            }
            return row
        }
        try JSONSerialization.data(withJSONObject: inventory).write(to: journal.appending(path: "seed.json"))
        let database = try store(folder.appending(path: "collection.anki2"))
        let manifest = OrbitInvite.Manifest(confirmed: nil, version: 1, key: key, predecessor: nil,
                                            database: database, media: media)
        return try put(JSONEncoder().encode(manifest), kind: "manifest")
    }
}
