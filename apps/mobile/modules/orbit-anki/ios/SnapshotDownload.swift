import Foundation

struct OrbitInvite: Codable, Sendable {
    let version: Int
    let url: URL
    let token: String
    let manifest: String
    let secret: Data
    let base: String?

    static func decode(_ input: Data) throws -> Self {
        guard input.count <= 4096 else { throw OrbitError("Invalid Orbit invitation size.") }
        let invite = try JSONDecoder().decode(Self.self, from: input)
        try invite.validate()
        return invite
    }

    func validate() throws {
        try OrbitLink.validate(url, token: token)
        guard version == 1 || version == 2, secret.count == 32, OrbitLink.validID(manifest),
              base.map(OrbitLink.validID) ?? true else {
            throw OrbitError("Invalid Orbit invitation.")
        }
    }

    struct Confirmed: Codable, Sendable {
        let base: String
        let cursor: Int
        let checkpoint: String
    }
}

extension Backend {
    func install<T: Decodable>(_ step: String, _ input: Object = [:], as: T.Type) throws -> T {
        var request = input
        request["action"] = "installation"
        request["step"] = step
        return try JSONDecoder().decode(T.self, from: data("OrbitProfile", request))
    }
}

extension OrbitInvite {
    // A cold cache needs the manifest before Rust can plan the other objects.
    func download(_ core: Backend, into cache: URL, isolation: isolated (any Actor)? = #isolation) async throws {
        struct Batch: Decodable { let missing: [String]; let manifest: Bool }
        for _ in 0..<2 {
            let batch = try core.install("plan", ["token": token], as: Batch.self)
            for id in batch.missing {
                try Task.checkCancellation()
                guard OrbitLink.validID(id) else { throw OrbitError("Invalid snapshot object.") }
                let endpoint = url.deletingLastPathComponent().appending(path: "objects").appending(path: id)
                let reply = try await RelaySession.send(endpoint, token: token, headers: [:], body: nil)
                guard reply.status == 200, (29...8 * 1024 * 1024).contains(reply.body.count) else {
                    throw OrbitError("Couldn’t download the snapshot. Choose the same invitation to retry.")
                }
                try reply.body.write(to: cache.appending(path: id), options: .atomic)
            }
            if !batch.manifest { return }
        }
        throw OrbitError("Invalid snapshot manifest.")
    }
}
