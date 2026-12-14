// The initial library can be ready for study before all of its audio
// arrives. A chunk can travel in an otherwise empty media reply or in a
// separate download. Both must go to the same private staging location.
// The review screen should only refresh after the complete file is ready.

import Foundation

// The Rust journal owns authentication, partial file checkpoints and
// publication. The actor only supplies ciphertext from the configured host.
enum InitialAttachment {
    static func fetch(_ id: String, inline: Data?, link: OrbitLink, folder: URL) async throws {
        guard OrbitLink.validID(id), link.seedKey != nil else {
            throw OrbitError("Initial attachment key unavailable.")
        }
        let bytes: Data
        if let inline { bytes = inline }
        else { bytes = try await download(id, link: link) }
        guard (29...8 * 1024 * 1024).contains(bytes.count) else {
            throw OrbitError("Unexpected attachment size.")
        }
        try Task.checkCancellation()
        try bytes.write(to: folder.appending(path: "orbit-media/seed.chunk"), options: .atomic)
    }

    // A server without the optional combined response still exposes
    // the original authenticated object route used during pairing.
    private static func download(_ id: String, link: OrbitLink) async throws -> Data {
        let url = link.url.deletingLastPathComponent().appending(path: "objects").appending(path: id)
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        request.setValue("Bearer " + link.token, forHTTPHeaderField: "Authorization")
        let (bytes, response) = try await URLSession.shared.data(for: request, delegate: RelaySession.shared)
        if (response as? HTTPURLResponse)?.statusCode == 401 { throw RelayError.accessDenied }
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw OrbitError("Initial attachment download failed.")
        }
        return bytes
    }
}
