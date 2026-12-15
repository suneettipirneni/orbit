import Foundation

#if os(macOS) && SWIFT_PACKAGE && ORBIT_HOST_TESTS
import Synchronization

// The unsigned command-line tests have no iOS app identity. Keep their
// disposable credentials out of the developer's login Keychain. Reopening
// a profile in this process must still resolve its random account reference.
//
//   profile folder -> account ID -> process-local bytes
//
// Preserve the insert-only rule so recovery cannot silently replace a
// competing link. Only the iOS runner can verify persistence across launches.
extension LinkKeychain {
    private static let items = Mutex<[String: Data]>([:])

    static func saveData(_ data: Data, id: String) throws {
        try items.withLock { entries in
            guard entries[id] == nil else { throw OrbitError("Duplicate test account.") }
            entries[id] = data
        }
    }

    static func lookup(_ id: String) throws -> Data? {
        items.withLock { $0[id] }
    }

    static func remove(_ id: String) {
        items.withLock { $0[id] = nil }
    }
}
#else
import Security

extension LinkKeychain {
    private static func item(_ id: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "app.orbitflashcards.replica.v1",
         kSecAttrAccount as String: id]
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
#endif
