import Foundation
#if SWIFT_PACKAGE
import COrbit
#endif

typealias Object = [String: Any]

extension Dictionary where Key == String, Value == Any {
    func read<T>(_ key: String) throws -> T {
        guard let value = self[key] as? T else {
            throw OrbitError("Anki returned an unexpected value for \(key).")
        }
        return value
    }
}

// This is the Swift end of the Rust bridge. Each actor owns its own
// handle. Sharing one pointer between Collection and OrbitMedia would let
// two tasks enter the same native state at once. Keep the handle private
// and copy the reply into Swift Data before freeing the Rust string.
final class Backend {
    private let pointer: OpaquePointer

    init() throws {
        guard let handle = orbit_create() else { throw OrbitError("Couldn’t start Anki.") }
        pointer = handle
    }

    deinit { orbit_destroy(pointer) }

    // Keep command names and SQL literal all the way to this boundary.
    // Even a closure holding a reference to data or rows must supply a
    // StaticString. User input belongs in the payload or bound arguments.
    // Only convert to String when crossing the C or JSON boundary.
    func data(_ method: StaticString, _ input: Object) throws -> Data {
        let json = try JSONSerialization.data(withJSONObject: input)
        var failed = false
        let output = orbit_call(pointer, method.description, String(decoding: json, as: UTF8.self), &failed)
        defer { orbit_free_string(output) }
        if failed { throw OrbitError(String(cString: output)) }
        return Data(bytes: output, count: strlen(output))
    }

    // Bypass Collection.call so checking the idle request never recursively
    // tries to interrupt itself. Rust reads only the presence of a packet.
    func hasPendingChanges() throws -> Bool {
        struct Outbox: Decodable { let pending: Bool }
        let status = try data("OrbitSync", ["action": "hasPending"])
        return try JSONDecoder().decode(Outbox.self, from: status).pending
    }

    func changedTables() throws -> Object {
        let reply = try data("OrbitSync", ["action": "takeTableChanges"])
        return try JSONSerialization.jsonObject(with: reply) as? Object ?? [:]
    }

    func rows(_ sql: StaticString, _ args: [Any]) throws -> [[Any]] {
        let data = try self.data("DBCommand", [
            "kind": "query", "sql": sql.description, "args": args, "first_row_only": false
        ])
        guard let rows = try JSONSerialization.jsonObject(with: data) as? [[Any]] else {
            throw OrbitError("Couldn’t read the collection.")
        }
        return rows
    }
}
