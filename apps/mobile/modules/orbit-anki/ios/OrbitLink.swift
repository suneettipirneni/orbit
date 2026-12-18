// A link tells the phone where to sync and how to open its changes.
// The relay credential permits requests and the collection key decrypts
// content. They have separate jobs. The profile folder refers to a
// Keychain entry so copying that folder alone does not grant access.

import Foundation

struct OrbitLink: Codable, Sendable {
    let key: String
    let token: String
    let url: URL
    var seedKey: String? = nil

    static func validID(_ value: String) -> Bool {
        value.utf8.count == 64 && value.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }

    // A hosted collection has one extra opaque path prefix. Derive the
    // account page from a validated link so no token ever reaches Safari.
    static func hosted(_ url: URL) -> Bool {
        let parts = url.pathComponents
        return parts.count == 5 && parts[1] == "c" && validID(parts[2])
            && url.path == "/c/\(parts[2])/v1/changes"
    }

    var accountOrigin: String? {
        guard Self.hosted(url) else { return nil }
        var origin = URLComponents(url: url, resolvingAgainstBaseURL: false)
        origin?.path = "/"
        return origin?.url?.absoluteString
    }

    static func validate(_ url: URL, token: String? = nil) throws {
        guard url.scheme == "https" || (url.scheme == "http" && url.host == "127.0.0.1"),
              url.host?.isEmpty == false, url.user == nil, url.password == nil,
              (url.path == "/v1/changes" || hosted(url)), url.query == nil, url.fragment == nil,
              token.map(validID) ?? true else { throw OrbitError("Invalid Orbit Sync endpoint.") }
    }

    func validate() throws {
        try Self.validate(url, token: token)
        guard seedKey.map(Self.validID) ?? true, Self.validID(key), key != token else { throw OrbitError("Invalid Orbit Sync key.") }
    }

    static func read(_ folder: URL) throws -> OrbitLink? {
        let account = folder.appending(path: "orbit-account")
        let data: Data
        if FileManager.default.fileExists(atPath: account.path) {
            data = try LinkKeychain.load(String(contentsOf: account, encoding: .utf8))
        } else {
            // Retain compatibility with the original, manually seeded test profiles.
            let file = folder.appending(path: "orbit-sync.json")
            guard FileManager.default.fileExists(atPath: file.path) else { return nil }
            data = try Data(contentsOf: file)
        }
        let link = try JSONDecoder().decode(Self.self, from: data)
        try link.validate()
        return link
    }
}

// A paired folder contains a random account reference. Never copy the
// invitation or bearer token into the installed profile or its backups.
enum LinkKeychain {
    static func save(_ link: OrbitLink, id: String) throws {
        try saveData(JSONEncoder().encode(link), id: id)
    }

    static func load(_ id: String) throws -> Data {
        guard let data = try lookup(id) else {
            throw OrbitError("This profile’s sync key is missing. Choose Add or import → Orbit Sync to restore access.")
        }
        return data
    }
}
