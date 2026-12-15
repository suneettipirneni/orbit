// A link tells the phone where to sync and how to open its changes.
// The relay credential permits requests and the collection key decrypts
// content. They have separate jobs. The profile folder refers to a
// Keychain entry so copying that folder alone does not grant access.

import Foundation
import Security

struct OrbitLink: Codable, Sendable {
    let key: String
    let token: String
    let url: URL
    var seedKey: String? = nil

    static func validID(_ value: String) -> Bool {
        value.utf8.count == 64 && value.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }

    static func validate(_ url: URL, token: String) throws {
        guard url.scheme == "https" || (url.scheme == "http" && url.host == "127.0.0.1"),
              url.host?.isEmpty == false, url.user == nil, url.password == nil,
              url.path == "/v1/changes", url.query == nil, url.fragment == nil,
              validID(token) else { throw OrbitError("Invalid Orbit Sync endpoint.") }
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
    private static func item(_ id: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "app.orbitflashcards.replica.v1",
         kSecAttrAccount as String: id]
    }

    static func save(_ link: OrbitLink, id: String) throws {
        try saveData(JSONEncoder().encode(link), id: id)
    }

    static func saveData(_ data: Data, id: String) throws {
        var query = item(id)
        query[kSecValueData as String] = data
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(query as CFDictionary, nil)
        guard status == errSecSuccess else {
            throw OrbitError("Couldn’t save Orbit Sync keys to Keychain (\(status)).")
        }
    }

    static func load(_ id: String) throws -> Data {
        guard let data = try lookup(id) else {
            throw OrbitError("This profile’s sync key is missing. Choose Add or import → Orbit Sync to restore access.")
        }
        return data
    }

    static func lookup(_ id: String) throws -> Data? {
        var query = item(id)
        query[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess,
              let bytes = result as? Data else {
            throw OrbitError("The Orbit Sync keys for this profile are unavailable.")
        }
        return bytes
    }

    static func remove(_ id: String) {
        SecItemDelete(item(id) as CFDictionary)
    }
}
