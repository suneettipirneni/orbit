import Foundation

enum LinkRecovery {
    static func missingAccount(in folder: URL) throws -> String? {
        let id = try String(contentsOf: folder.appending(path: "orbit-account"), encoding: .utf8)
        guard UUID(uuidString: id) != nil else { throw OrbitError("Invalid Orbit account reference.") }
        return try LinkKeychain.lookup(id) == nil ? id : nil
    }
}
